
import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  onSnapshot,
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';
import {
  db,
  auth,
  isFirestoreWriteQuotaExhausted,
  markFirestoreWriteQuotaExhausted,
} from '../../lib/firebase';
import { 
  SchoolConfig, 
  AcademicYearConfig, 
  PersonnelProfile, 
  ClassConfig, 
  SubjectAllocation, 
  StudentMaster,
  Student,
  GovernanceAssignment,
  AuditTrailEntry,
  ImportSession,
  RollbackRecord,
  SchoolSettings,
  SchoolProfile,
  UserProfile
} from '../../types';
import { GuruImportRow, GuruImportPreviewResponse, ApdmStudentImportRow, ApdmStudentImportPreviewResponse } from '../../types/isepadu';
import { deepSanitizeFirestore } from '../../utils/sanitizeFirestore';
import {
  MYSG_DEFAULT_CATALOG,
  MySGJawatankuasaItem,
  computeTeacherWorkloadRadar,
  mergeMySGCatalogWithSaved,
  resolveMySGItemsWithPersonnel,
} from '../../utils/mysgJawatankuasaCatalog';
import { MySGJawatankuasaTab } from './MySGJawatankuasaTab';
import { VisitorPassGeneratorCard } from './VisitorPassGeneratorCard';
import { StudentProfileModal } from '../Student/StudentProfileModal';
import { TimetableSystem } from '../Timetable/TimetableSystem';
import { StaffRoleCell } from './StaffRoleCell';
import { SchoolLogo } from '../SchoolLogo';
import { SchoolLogoModal } from '../SchoolLogoModal';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';
import {
  DEFAULT_SCHOOL_DRIVE_WEBHOOK_URL,
  DEFAULT_SCHOOL_DRIVE_SECRET_TOKEN,
  DEFAULT_SCHOOL_DRIVE_ACCOUNT_EMAIL,
  testSchoolDriveConnection,
} from '../../utils/schoolDriveArchive';
import {
  belongsToSchool,
  DEFAULT_SCHOOL_NAME,
  DEFAULT_SCHOOL_SLOGAN,
  isLegacyDefaultSchool,
  normalizeActiveSchoolCode,
  scopedDocId,
} from '../../utils/schoolTenant';
import { 
  Settings, 
  Calendar, 
  UserSquare, 
  BookOpen, 
  Building2, 
  Users2, 
  UploadCloud, 
  Plus, 
  Edit3, 
  Trash2, 
  Save, 
  Check, 
  X, 
  AlertTriangle, 
  Search, 
  Sparkles,
  ArrowRight,
  Clipboard,
  ShieldCheck,
  Languages,
  CheckSquare,
  Square,
  GraduationCap,
  AlertCircle,
  FolderOpen,
  Users,
  FileSpreadsheet,
  Link as LinkIcon,
  CheckCircle2,
  RefreshCw,
  FileText,
  History,
  Layers,
  Key,
  Network
} from 'lucide-react';
import { CartaOrganisasiCenter } from '../CartaOrganisasi/CartaOrganisasiCenter';
import { isGuruKelasItem, extractGuruKelasYearLevel } from '../../utils/cartaOrganisasiHelper';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || 'current-user',
      email: auth.currentUser?.email || 'user-email',
    },
    operationType,
    path
  };
  console.warn('Firestore Master Data warning: ', JSON.stringify(errInfo));
}

async function parseResponseSafely(res: Response, defaultError: string): Promise<any> {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || data.error || `${defaultError} (HTTP ${res.status})`);
    }
    return data;
  }
  const text = await res.text();
  const cleanText = text.trim();
  if (!res.ok) {
    if (res.status === 503 || cleanText.includes('warmup')) {
      throw new Error('Pangkalan Data iSEPADU Core belum dapat dicapai. Sila pastikan pangkalan data aktif.');
    }
    const isHtml = cleanText.startsWith('<');
    throw new Error(isHtml ? `${defaultError} (HTTP ${res.status})` : (cleanText || `${defaultError} (HTTP ${res.status})`));
  }
  if (cleanText.startsWith('<')) {
    throw new Error('Pelayan mengembalikan respons HTML dan bukan JSON (Pangkalan Data Core mungkin sedang di luar talian).');
  }
  return { text: cleanText };
}

import {
  ModularCard,
  ModuleBreadcrumbBar,
} from '../Shell/ModularPortalComponents';

export type MDSubTab = 'config' | 'academic_years' | 'personnel' | 'mysg_jawatankuasa' | 'carta_organisasi' | 'classes' | 'subject_allocations' | 'students' | 'import' | 'history' | 'audit';

interface MasterDataDashboardProps {
  schoolCode?: string;
  schoolSettings?: SchoolSettings | null;
  currentUser?: UserProfile | null;
  onUpdateSchoolSettings?: (updated: SchoolSettings) => void;
  modularMode?: boolean;
  initialSubTab?: MDSubTab;
  jumpToken?: number;
  onBackToMainDashboard?: () => void;
  parentModuleLabel?: string;
  onBackToParentModule?: () => void;
}

export default function MasterDataDashboard({
  schoolCode: propSchoolCode,
  schoolSettings,
  currentUser,
  onUpdateSchoolSettings,
  modularMode = false,
  initialSubTab,
  jumpToken = 0,
  onBackToMainDashboard,
  parentModuleLabel,
  onBackToParentModule,
}: MasterDataDashboardProps = {}) {
  const tenant = useSchoolTenant();
  const activeSchoolCode = normalizeActiveSchoolCode(propSchoolCode || schoolSettings?.schoolCode || tenant.schoolCode);
  const displaySchoolName =
    schoolSettings?.schoolName || tenant.schoolName || (isLegacyDefaultSchool(activeSchoolCode) ? DEFAULT_SCHOOL_NAME : activeSchoolCode);
  const roleUpper = String(currentUser?.role || '').toUpperCase();
  const isGuruBesarOrAdmin =
    (roleUpper === 'PRINCIPAL' ||
      roleUpper === 'GURU_BESAR' ||
      roleUpper === 'ADMIN' ||
      roleUpper === 'SYSTEM_ADMIN' ||
      currentUser?.category === 'PRINCIPAL') &&
    roleUpper !== 'INSPECTOR';
  const [activeSubTab, setActiveSubTab] = useState<MDSubTab>(initialSubTab || 'config');
  const [showSubHub, setShowSubHub] = useState<boolean>(
    Boolean(modularMode && !initialSubTab)
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
      setShowSubHub(false);
    } else if (modularMode && jumpToken > 0) {
      setShowSubHub(true);
    }
  }, [initialSubTab, jumpToken, modularMode]);

  // Core Data States
  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig | null>(null);
  const [academicYears, setAcademicYears] = useState<AcademicYearConfig[]>([]);
  const [personnel, setPersonnel] = useState<PersonnelProfile[]>([]);
  const [personnelError, setPersonnelError] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassConfig[]>([]);
  const [allocations, setAllocations] = useState<SubjectAllocation[]>([]);
  const [studentMasters, setStudentMasters] = useState<StudentMaster[]>([]);
  const [activeEnrollments, setActiveEnrollments] = useState<Student[]>([]);

  // Governance, Import, and Override States
  const [governanceAssignments, setGovernanceAssignments] = useState<GovernanceAssignment[]>([]);
  const [mysgItems, setMysgItems] = useState<MySGJawatankuasaItem[]>(() =>
    mergeMySGCatalogWithSaved(null)
  );
  const [mysgLoading, setMysgLoading] = useState<boolean>(true);
  const [importSessions, setImportSessions] = useState<ImportSession[]>([]);
  const [auditTrail, setAuditTrail] = useState<AuditTrailEntry[]>([]);
  const [portfolioInput, setPortfolioInput] = useState('');
  const [committeeInput, setCommitteeInput] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [profileSaveMsg, setProfileSaveMsg] = useState<string | null>(null);
  const [showOverrideModal, setShowOverrideModal] = useState(false);
  const [overrideJustification, setOverrideJustification] = useState('');
  const [pendingAllocation, setPendingAllocation] = useState<any>(null);
  const [allocationViewMode, setAllocationViewMode] = useState<'matrix' | 'table'>('matrix');

  // Selection state for filters
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>('2026');
  const [showQuickYearCreator, setShowQuickYearCreator] = useState<boolean>(false);
  const [quickYearInput, setQuickYearInput] = useState<string>('');
  const [showVisitorPassModal, setShowVisitorPassModal] = useState<boolean>(false);

  // Initial Fetching scoped to activeSchoolCode
  useEffect(() => {
    fetchSchoolConfig();
    fetchAcademicYears();
    fetchPersonnel();
    fetchImportSessions();
    fetchAuditTrail();
  }, [activeSchoolCode]);

  useEffect(() => {
    if (selectedAcademicYear) {
      fetchClasses(selectedAcademicYear);
      fetchAllocations(selectedAcademicYear);
      fetchEnrollments(selectedAcademicYear);
      fetchGovernanceAssignments(selectedAcademicYear);
    }
  }, [selectedAcademicYear, activeSchoolCode]);

  // Real-time onSnapshot subscription for MySG catalog on academic year switch (strictly read-only, never auto-overwrites cloud)
  useEffect(() => {
    if (!selectedAcademicYear) return;
    const resolvedSchoolCode = (activeSchoolCode || 'YCC3404').trim() || 'YCC3404';
    const aySlug = (selectedAcademicYear || '2026').replace(/\//g, '-');
    const mysgPrimaryId = `${resolvedSchoolCode}_${aySlug}`;
    const catalogDocId = `mysg_catalog_${resolvedSchoolCode}_${aySlug}`;
    const directGovDocId = `mysg_jawatankuasa_${aySlug}`;
    const govDocId = scopedDocId(resolvedSchoolCode, `mysg_jawatankuasa_${aySlug}`);

    setMysgLoading(true);
    let cancelled = false;

    const unsub = onSnapshot(
      doc(db, 'mysg_catalog', mysgPrimaryId),
      async (snap) => {
        if (cancelled) return;
        // Filter out local cache misses so an uncached doc never triggers premature fallback
        if (snap.metadata.fromCache && !snap.exists()) return;

        if (
          snap.exists() &&
          Array.isArray(snap.data()?.items) &&
          snap.data().items.length > 0
        ) {
          setMysgItems(
            mergeMySGCatalogWithSaved(snap.data().items as MySGJawatankuasaItem[])
          );
          setMysgLoading(false);
          return;
        }

        // Fallback read from school_config or school_governance only when server confirms mysg_catalog doc does not exist yet
        try {
          const [configSnap, directGovSnap, govSnap] = await Promise.all([
            getDoc(doc(db, 'school_config', catalogDocId)).catch(() => null),
            getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
            getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
          ]);
          if (cancelled) return;

          if (
            configSnap?.exists() &&
            Array.isArray(configSnap.data()?.items) &&
            configSnap.data().items.length > 0
          ) {
            setMysgItems(
              mergeMySGCatalogWithSaved(configSnap.data().items as MySGJawatankuasaItem[])
            );
          } else if (
            directGovSnap?.exists() &&
            Array.isArray(directGovSnap.data()?.items) &&
            directGovSnap.data().items.length > 0
          ) {
            setMysgItems(
              mergeMySGCatalogWithSaved(directGovSnap.data().items as MySGJawatankuasaItem[])
            );
          } else if (
            govSnap?.exists() &&
            Array.isArray(govSnap.data()?.items) &&
            govSnap.data().items.length > 0
          ) {
            setMysgItems(
              mergeMySGCatalogWithSaved(govSnap.data().items as MySGJawatankuasaItem[])
            );
          } else if (aySlug === '2026') {
            const [altPrimary, altConfig, altDirectGov, altGov] = await Promise.all([
              getDoc(doc(db, 'mysg_catalog', `${resolvedSchoolCode}_2026-2027`)).catch(() => null),
              getDoc(doc(db, 'school_config', `mysg_catalog_${resolvedSchoolCode}_2026-2027`)).catch(() => null),
              getDoc(doc(db, 'school_governance', 'mysg_jawatankuasa_2026-2027')).catch(() => null),
              getDoc(doc(db, 'school_governance', scopedDocId(resolvedSchoolCode, 'mysg_jawatankuasa_2026-2027'))).catch(() => null),
            ]);
            if (cancelled) return;
            const altPick =
              (altPrimary?.exists() ? altPrimary.data()?.items : null) ||
              (altConfig?.exists() ? altConfig.data()?.items : null) ||
              (altDirectGov?.exists() ? altDirectGov.data()?.items : null) ||
              (altGov?.exists() ? altGov.data()?.items : null) ||
              null;
            if (Array.isArray(altPick) && altPick.length > 0) {
              setMysgItems(mergeMySGCatalogWithSaved(altPick as MySGJawatankuasaItem[]));
            } else {
              setMysgItems(mergeMySGCatalogWithSaved(null));
            }
          } else {
            // New session without saved cloud doc: display full 79-item catalog in memory without writing to Firestore
            setMysgItems(mergeMySGCatalogWithSaved(null));
          }
        } catch (err) {
          console.warn('Fallback read for MySG catalog error:', err);
          if (!cancelled) {
            setMysgItems(mergeMySGCatalogWithSaved(null));
          }
        } finally {
          if (!cancelled) {
            setMysgLoading(false);
          }
        }
      },
      async (err) => {
        console.warn('onSnapshot mysg_catalog error, attempting fallback read:', err);
        if (cancelled) return;
        try {
          const [configSnap, directGovSnap, govSnap] = await Promise.all([
            getDoc(doc(db, 'school_config', catalogDocId)).catch(() => null),
            getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
            getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
          ]);
          if (cancelled) return;
          if (
            configSnap?.exists() &&
            Array.isArray(configSnap.data()?.items) &&
            configSnap.data().items.length > 0
          ) {
            setMysgItems(
              mergeMySGCatalogWithSaved(configSnap.data().items as MySGJawatankuasaItem[])
            );
          } else if (
            directGovSnap?.exists() &&
            Array.isArray(directGovSnap.data()?.items) &&
            directGovSnap.data().items.length > 0
          ) {
            setMysgItems(
              mergeMySGCatalogWithSaved(directGovSnap.data().items as MySGJawatankuasaItem[])
            );
          } else if (
            govSnap?.exists() &&
            Array.isArray(govSnap.data()?.items) &&
            govSnap.data().items.length > 0
          ) {
            setMysgItems(
              mergeMySGCatalogWithSaved(govSnap.data().items as MySGJawatankuasaItem[])
            );
          } else {
            setMysgItems(mergeMySGCatalogWithSaved(null));
          }
        } catch {
          if (!cancelled) {
            setMysgItems(mergeMySGCatalogWithSaved(null));
          }
        } finally {
          if (!cancelled) {
            setMysgLoading(false);
          }
        }
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [selectedAcademicYear, activeSchoolCode]);

  useEffect(() => {
    if (activeSubTab === 'audit') {
      fetchAuditTrail();
    } else if (activeSubTab === 'history') {
      fetchImportSessions();
    }
  }, [activeSubTab, activeSchoolCode]);

  // Audit trail writer helper
  const logAuditTrail = async (
    actionType: 'CREATE' | 'UPDATE' | 'DELETE' | 'STATE_CHANGE' | 'AUTHORIZE' | 'IMPORT' | 'ROLLBACK',
    layer: number,
    entityId: string,
    details: string
  ) => {
    try {
      const entry: AuditTrailEntry = {
        schoolCode: activeSchoolCode,
        timestamp: new Date().toISOString(),
        actor_id: auth.currentUser?.uid || 'admin-user',
        actor_name: auth.currentUser?.displayName || auth.currentUser?.email || 'Pentadbir Utama',
        actor_role: 'admin',
        action_type: actionType,
        layer,
        entity_id: entityId,
        details
      };
      await addDoc(collection(db, 'audit_trail'), entry);
    } catch (err) {
      console.error('Failed to write audit trail:', err);
    }
  };

  const fetchGovernanceAssignments = async (ay: string) => {
    try {
      const q = query(collection(db, 'governance_assignments'), where('academicYear', '==', ay));
      const snap = await getDocs(q);
      setGovernanceAssignments(
        snap.docs
          .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
          .map(d => ({ id: d.id, ...d.data() } as GovernanceAssignment))
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, 'governance_assignments');
    }
  };

  const fetchMySGCatalog = async (ay: string) => {
    try {
      const resolvedSchoolCode = (activeSchoolCode || 'YCC3404').trim() || 'YCC3404';
      const aySlug = (ay || '2026').replace(/\//g, '-');
      const mysgPrimaryId = `${resolvedSchoolCode}_${aySlug}`;
      const catalogDocId = `mysg_catalog_${resolvedSchoolCode}_${aySlug}`;
      const directGovDocId = `mysg_jawatankuasa_${aySlug}`;
      const govDocId = scopedDocId(resolvedSchoolCode, `mysg_jawatankuasa_${aySlug}`);

      const [primarySnap, configSnap, directGovSnap, govSnap] = await Promise.all([
        getDoc(doc(db, 'mysg_catalog', mysgPrimaryId)).catch(() => null),
        getDoc(doc(db, 'school_config', catalogDocId)).catch(() => null),
        getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
        getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
      ]);

      if (primarySnap?.exists() && Array.isArray(primarySnap.data()?.items) && primarySnap.data().items.length > 0) {
        setMysgItems(mergeMySGCatalogWithSaved(primarySnap.data().items as MySGJawatankuasaItem[]));
      } else if (configSnap?.exists() && Array.isArray(configSnap.data()?.items) && configSnap.data().items.length > 0) {
        setMysgItems(mergeMySGCatalogWithSaved(configSnap.data().items as MySGJawatankuasaItem[]));
      } else if (directGovSnap?.exists() && Array.isArray(directGovSnap.data()?.items) && directGovSnap.data().items.length > 0) {
        setMysgItems(mergeMySGCatalogWithSaved(directGovSnap.data().items as MySGJawatankuasaItem[]));
      } else if (govSnap?.exists() && Array.isArray(govSnap.data()?.items) && govSnap.data().items.length > 0) {
        setMysgItems(mergeMySGCatalogWithSaved(govSnap.data().items as MySGJawatankuasaItem[]));
      } else {
        setMysgItems(mergeMySGCatalogWithSaved(null));
      }
    } catch (e) {
      console.warn('Could not fetch MySG catalog:', e);
      setMysgItems(mergeMySGCatalogWithSaved(null));
    }
  };

  const fetchImportSessions = async () => {
    try {
      const snap = await getDocs(collection(db, 'import_sessions'));
      const list = snap.docs
        .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
        .map(d => ({ id: d.id, ...d.data() } as ImportSession));
      list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      setImportSessions(list);
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, 'import_sessions');
    }
  };

  const fetchAuditTrail = async () => {
    try {
      const snap = await getDocs(collection(db, 'audit_trail'));
      const list = snap.docs
        .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
        .map(d => {
          const data = d.data();
          const rawDetails = data.details;
          const detailsString = typeof rawDetails === 'object' && rawDetails !== null
            ? (rawDetails.message || rawDetails.description || JSON.stringify(rawDetails))
            : String(rawDetails || '');

          return {
            id: d.id,
            schoolCode: data.schoolCode || activeSchoolCode,
            timestamp: data.timestamp || new Date().toISOString(),
            actor_id: data.actor_id || '',
            actor_name: data.actor_name || 'Pentadbir',
            actor_role: data.actor_role || 'admin',
            action_type: data.action_type || 'UPDATE',
            layer: data.layer || 1,
            entity_id: data.entity_id || '',
            details: detailsString
          } as AuditTrailEntry;
        });
      list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      setAuditTrail(list);
    } catch (e) {
      console.error('Failed to fetch audit trail logs:', e);
    }
  };

  // Fetch functions scoped strictly by activeSchoolCode
  const fetchSchoolConfig = async () => {
    const configDocId = scopedDocId(activeSchoolCode, 'default');
    try {
      const [configSnap, schoolSnap] = await Promise.all([
        getDoc(doc(db, 'school_config', configDocId)),
        getDoc(doc(db, 'schools', activeSchoolCode)).catch(() => null),
      ]);
      const sp = schoolSnap?.exists() ? (schoolSnap.data() as SchoolProfile) : null;
      if (configSnap.exists()) {
        const cfg = configSnap.data() as SchoolConfig;
        const merged: SchoolConfig = {
          ...cfg,
          schoolCode: activeSchoolCode,
          schoolName: sp?.schoolName || cfg.schoolName || displaySchoolName,
          schoolLogo: sp?.logoUrl ?? cfg.schoolLogo ?? schoolSettings?.schoolLogo ?? '',
          slogan: sp?.slogan || cfg.slogan || schoolSettings?.slogan || DEFAULT_SCHOOL_SLOGAN,
          adminEmails: sp?.adminEmails || cfg.adminEmails || schoolSettings?.adminEmails || [],
          schoolDriveWebhookUrl:
            cfg.schoolDriveWebhookUrl ||
            sp?.schoolDriveWebhookUrl ||
            schoolSettings?.schoolDriveWebhookUrl ||
            DEFAULT_SCHOOL_DRIVE_WEBHOOK_URL,
          schoolDriveSecretToken:
            cfg.schoolDriveSecretToken ||
            sp?.schoolDriveSecretToken ||
            schoolSettings?.schoolDriveSecretToken ||
            DEFAULT_SCHOOL_DRIVE_SECRET_TOKEN,
          schoolDriveAccountEmail:
            cfg.schoolDriveAccountEmail ||
            sp?.schoolDriveAccountEmail ||
            schoolSettings?.schoolDriveAccountEmail ||
            DEFAULT_SCHOOL_DRIVE_ACCOUNT_EMAIL,
        };
        setSchoolConfig(merged);
      } else {
        const defaultConfig: SchoolConfig = {
          id: configDocId,
          schoolCode: activeSchoolCode,
          schoolName: sp?.schoolName || displaySchoolName,
          schoolType: sp?.schoolType || 'SJKC',
          schoolCategory: sp?.schoolCategory || 'SKM',
          hasPreschool: sp?.hasPreschool ?? false,
          hasPPKI: sp?.hasPPKI ?? false,
          academicSession: sp?.academicSession || '2026/2027',
          defaultLanguages: ['Bahasa Cina', 'Bahasa Melayu', 'English'],
          schoolLogo: sp?.logoUrl || schoolSettings?.schoolLogo || '',
          slogan: sp?.slogan || schoolSettings?.slogan || DEFAULT_SCHOOL_SLOGAN,
          adminEmails:
            sp?.adminEmails ||
            schoolSettings?.adminEmails ||
            (currentUser?.email ? [currentUser.email.toLowerCase().trim()] : []),
          schoolDriveWebhookUrl:
            sp?.schoolDriveWebhookUrl ||
            schoolSettings?.schoolDriveWebhookUrl ||
            DEFAULT_SCHOOL_DRIVE_WEBHOOK_URL,
          schoolDriveSecretToken:
            sp?.schoolDriveSecretToken ||
            schoolSettings?.schoolDriveSecretToken ||
            DEFAULT_SCHOOL_DRIVE_SECRET_TOKEN,
          schoolDriveAccountEmail:
            sp?.schoolDriveAccountEmail ||
            schoolSettings?.schoolDriveAccountEmail ||
            DEFAULT_SCHOOL_DRIVE_ACCOUNT_EMAIL,
        };
        if (!isFirestoreWriteQuotaExhausted()) {
          await setDoc(doc(db, 'school_config', configDocId), deepSanitizeFirestore(defaultConfig), { merge: true }).catch((err) => {
            markFirestoreWriteQuotaExhausted(err);
          });
        }
        setSchoolConfig(defaultConfig);
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.GET, `school_config/${configDocId}`);
    }
  };

  const fetchAcademicYears = async () => {
    try {
      const snap = await getDocs(collection(db, 'academic_years'));
      const list = snap.docs
        .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
        .map(d => ({ id: d.id, ...d.data() } as AcademicYearConfig));

      const requiredSessions = ['2026', '2027', '2028'];
      const existingYears = new Set(list.map(y => y.year));
      const hasAnyActive = list.some(y => y.status === 'active');

      for (const reqYear of requiredSessions) {
        if (!existingYears.has(reqYear)) {
          const docId = scopedDocId(activeSchoolCode, reqYear);
          const statusVal: 'active' | 'historical' =
            reqYear === '2026' && !hasAnyActive ? 'active' : 'historical';
          const payload: AcademicYearConfig = {
            id: docId,
            schoolCode: activeSchoolCode,
            year: reqYear,
            status: statusVal,
          };
          list.push(payload);
          if (!isFirestoreWriteQuotaExhausted()) {
            await setDoc(doc(db, 'academic_years', docId), payload, { merge: true }).catch((err) => {
              markFirestoreWriteQuotaExhausted(err);
              return null;
            });
          }
        }
      }

      list.sort((a, b) => a.year.localeCompare(b.year));
      setAcademicYears(list);

      if (!selectedAcademicYear || !list.some(y => y.year === selectedAcademicYear)) {
        const active = list.find(y => y.year === '2026') || list.find(y => y.status === 'active') || list[0];
        setSelectedAcademicYear(active.year);
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, 'academic_years');
    }
  };

  const handleQuickAddAndSelectAcademicYear = async (yearStr: string) => {
    const clean = yearStr.trim();
    if (!clean) return;
    try {
      const docId = scopedDocId(activeSchoolCode, clean);
      const payload: AcademicYearConfig = {
        id: docId,
        schoolCode: activeSchoolCode,
        year: clean,
        status: 'historical',
      };
      await setDoc(doc(db, 'academic_years', docId), payload, { merge: true });
      setAcademicYears(prev => {
        if (prev.some(y => y.year === clean)) return prev;
        return [...prev, payload].sort((a, b) => a.year.localeCompare(b.year));
      });
      setSelectedAcademicYear(clean);
    } catch (e) {
      console.warn('Could not add custom academic year:', e);
      setSelectedAcademicYear(clean);
    }
  };

  const fetchPersonnel = async () => {
    setPersonnelError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/core/personnel?schoolCode=${encodeURIComponent(activeSchoolCode)}`, {
        headers: {
          'Authorization': `Bearer ${idToken || ''}`
        }
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data.personnel) && data.personnel.length > 0) {
          const seenIds = new Set<string>();
          const seenEmails = new Set<string>();
          const deduped = (data.personnel as PersonnelProfile[]).filter((p) => {
            const idKey = String(p.id || '').trim();
            const emailKey = String(p.email || '').toLowerCase().trim();
            if (!p.name) return false;
            if ((idKey && seenIds.has(idKey)) || (emailKey && seenEmails.has(emailKey))) return false;
            if (idKey) seenIds.add(idKey);
            if (emailKey) seenEmails.add(emailKey);
            return true;
          });
          setPersonnel(deduped);
          setPersonnelError(null);
          return;
        }
      }
    } catch (apiErr: any) {
      console.warn('Could not fetch personnel from /api/core/personnel:', apiErr);
    }

    // Resilient Fallback 1: Query client Firestore `personnel` collection filtered by activeSchoolCode
    try {
      const pSnap = await getDocs(collection(db, 'personnel')).catch(() => null);
      if (pSnap && !pSnap.empty) {
        const scopedDocs = pSnap.docs.filter(d => belongsToSchool(d.data() as any, activeSchoolCode));
        if (scopedDocs.length > 0) {
          const seenIds = new Set<string>();
          const seenEmails = new Set<string>();
          const list = scopedDocs
            .map(d => ({ ...d.data(), id: d.id } as PersonnelProfile))
            .filter(p => {
              const idKey = String(p.id || '').trim();
              const emailKey = String(p.email || '').toLowerCase().trim();
              if (!p.name) return false;
              if ((idKey && seenIds.has(idKey)) || (emailKey && seenEmails.has(emailKey))) return false;
              if (idKey) seenIds.add(idKey);
              if (emailKey) seenEmails.add(emailKey);
              return true;
            });
          list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
          setPersonnel(list);
          setPersonnelError(null);
          return;
        }
      }
    } catch (fsErr) {
      console.warn('Firestore personnel read notice:', fsErr);
    }

    // Resilient Fallback 2: STRICTLY ONLY for YCC3404 legacy default school
    if (isLegacyDefaultSchool(activeSchoolCode)) {
      try {
        const rosterRes = await fetch(`/api/personnel/official-roster?schoolCode=${encodeURIComponent(activeSchoolCode)}`).catch(() => null);
        if (rosterRes && rosterRes.ok) {
          const rData = await rosterRes.json();
          if (Array.isArray(rData.roster) && rData.roster.length > 0) {
            const mappedRoster: PersonnelProfile[] = rData.roster.map((r: any) => ({
              id: r.id || `staff_${r.ic || Math.random().toString(36).substr(2, 9)}`,
              schoolCode: activeSchoolCode,
              name: String(r.name || '').trim().toUpperCase(),
              ic: String(r.ic || '').replace(/[^0-9]/g, ''),
              gender: (r.gender === 'P' || r.gender === 'Perempuan') ? 'P' : 'L',
              email: String(r.email || '').toLowerCase().trim(),
              phone: String(r.phone || '').trim(),
              staffFileNo: String(r.staffFileNo || '').trim(),
              grade: String(r.grade || '').trim(),
              position: String(r.position || 'GURU').trim(),
              majorOption: String(r.majorOption || '').trim(),
              minorOption: String(r.minorOption || '').trim(),
              employmentStatus: 'Tetap',
              teachingStatus: 'Aktif',
              category: r.category || (r.position === 'GB' ? 'PRINCIPAL' : ((r.category === 'AKP' || r.position === 'PKA' || r.position === 'PPM') ? 'AKP' : 'GURU')),
              portfolios: [],
              committees: [],
              coordinators: [],
              additionalResponsibilities: [],
            }));
            mappedRoster.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
            setPersonnel(mappedRoster);
            setPersonnelError(null);

            if (!isFirestoreWriteQuotaExhausted()) {
              try {
                const batch = writeBatch(db);
                mappedRoster.forEach(p => {
                  const docRef = doc(db, 'personnel', p.id);
                  batch.set(docRef, p, { merge: true });
                });
                await batch.commit().catch((err) => {
                  markFirestoreWriteQuotaExhausted(err);
                  return null;
                });
              } catch (seedErr) {
                markFirestoreWriteQuotaExhausted(seedErr);
                console.warn('Background seed to personnel collection:', seedErr);
              }
            }
            return;
          }
        }
      } catch (rosterErr) {
        console.warn('Could not load official roster fallback:', rosterErr);
      }
    }

    setPersonnel([]);
    setPersonnelError(null);
  };

  const fetchClasses = async (ay: string) => {
    try {
      const q = query(collection(db, 'classes'), where('academicYear', '==', ay));
      const snap = await getDocs(q);
      setClasses(
        snap.docs
          .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
          .map(d => ({ id: d.id, ...d.data() } as ClassConfig))
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, 'classes');
    }
  };

  const fetchAllocations = async (ay: string) => {
    try {
      const q = query(collection(db, 'subject_allocations'), where('academicYear', '==', ay));
      const snap = await getDocs(q);
      setAllocations(
        snap.docs
          .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
          .map(d => ({ id: d.id, ...d.data() } as SubjectAllocation))
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, 'subject_allocations');
    }
  };

  const fetchEnrollments = async (ay: string) => {
    try {
      const mSnap = await getDocs(collection(db, 'student_master'));
      setStudentMasters(
        mSnap.docs
          .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
          .map(d => ({ student_id: d.id, ...d.data() } as StudentMaster))
      );

      const q = query(collection(db, 'students'), where('academic_year', '==', ay));
      const snap = await getDocs(q);
      setActiveEnrollments(
        snap.docs
          .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
          .map(d => ({ id: d.id, ...d.data() } as Student))
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, 'students');
    }
  };

  // ==========================================
  // MODULE 1: School Configuration & Dynamic Branding Form
  // ==========================================
  const [configForm, setConfigForm] = useState<Partial<SchoolConfig>>({});
  const [editingConfig, setEditingConfig] = useState(false);
  const [isLogoModalOpen, setIsLogoModalOpen] = useState(false);
  const [testingDrive, setTestingDrive] = useState(false);
  const [driveTestResult, setDriveTestResult] = useState<{
    success: boolean;
    message: string;
    folderUrl?: string;
    fileUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (schoolConfig) setConfigForm(schoolConfig);
  }, [schoolConfig]);

  const handleTestSchoolDrive = async () => {
    setTestingDrive(true);
    setDriveTestResult(null);
    try {
      const res = await testSchoolDriveConnection({
        schoolCode: activeSchoolCode,
        academicYear: selectedAcademicYear || '2026',
        webhookUrl:
          (configForm.schoolDriveWebhookUrl || '').trim() || DEFAULT_SCHOOL_DRIVE_WEBHOOK_URL,
        secretToken:
          (configForm.schoolDriveSecretToken || '').trim() || DEFAULT_SCHOOL_DRIVE_SECRET_TOKEN,
      });
      if (res.success) {
        setDriveTestResult({
          success: true,
          message:
            res.message ||
            'Sambungan ke Google Drive Rasmi Sekolah berjaya disahkan! Folder SKAS/SKPM sedia menerima dokumen.',
          folderUrl: res.folderUrl,
          fileUrl: res.fileUrl,
        });
      } else {
        setDriveTestResult({
          success: false,
          message: res.error || 'Gagal menguji sambungan ke Google Drive Rasmi Sekolah.',
        });
      }
    } catch (err: any) {
      setDriveTestResult({
        success: false,
        message: err?.message || 'Ralat rangkaian semasa menguji sambungan Drive Sekolah.',
      });
    } finally {
      setTestingDrive(false);
    }
  };

  const saveSchoolConfig = async () => {
    if (!configForm.schoolName) return;
    setLoading(true);
    setProfileSaveMsg(null);
    try {
      const nowIso = new Date().toISOString();
      const cleanName = configForm.schoolName.trim();
      const cleanLogo = (configForm.schoolLogo || '').trim();
      const cleanSlogan = (configForm.slogan || '').trim() || DEFAULT_SCHOOL_SLOGAN;
      const cleanDriveWebhook =
        (configForm.schoolDriveWebhookUrl || '').trim() || DEFAULT_SCHOOL_DRIVE_WEBHOOK_URL;
      const cleanDriveToken =
        (configForm.schoolDriveSecretToken || '').trim() || DEFAULT_SCHOOL_DRIVE_SECRET_TOKEN;
      const cleanDriveEmail =
        (configForm.schoolDriveAccountEmail || '').trim() || DEFAULT_SCHOOL_DRIVE_ACCOUNT_EMAIL;
      const cleanAdmins = Array.from(
        new Set(
          (configForm.adminEmails || [])
            .map((em) => String(em).toLowerCase().trim())
            .filter(Boolean)
        )
      );

      const configDocId = scopedDocId(activeSchoolCode, 'default');
      const settingsDocId = scopedDocId(activeSchoolCode, 'general');

      const nextConfig: SchoolConfig = {
        ...(schoolConfig || {
          id: configDocId,
          schoolName: cleanName,
          schoolType: 'SJKC',
          schoolCategory: 'SKM',
          hasPreschool: false,
          hasPPKI: false,
          academicSession: '2026/2027',
          defaultLanguages: ['Bahasa Cina', 'Bahasa Melayu', 'English'],
        }),
        ...configForm,
        id: configDocId,
        schoolCode: activeSchoolCode,
        schoolName: cleanName,
        schoolLogo: cleanLogo,
        slogan: cleanSlogan,
        adminEmails: cleanAdmins,
        schoolDriveWebhookUrl: cleanDriveWebhook,
        schoolDriveSecretToken: cleanDriveToken,
        schoolDriveAccountEmail: cleanDriveEmail,
      };

      await setDoc(doc(db, 'school_config', configDocId), deepSanitizeFirestore(nextConfig), { merge: true });

      await setDoc(
        doc(db, 'schools', activeSchoolCode),
        deepSanitizeFirestore({
          schoolCode: activeSchoolCode,
          schoolName: cleanName,
          logoUrl: cleanLogo,
          slogan: cleanSlogan,
          adminEmails: cleanAdmins,
          schoolType: nextConfig.schoolType,
          schoolCategory: nextConfig.schoolCategory,
          hasPreschool: nextConfig.hasPreschool,
          hasPPKI: nextConfig.hasPPKI,
          academicSession: nextConfig.academicSession,
          schoolDriveWebhookUrl: cleanDriveWebhook,
          schoolDriveSecretToken: cleanDriveToken,
          schoolDriveAccountEmail: cleanDriveEmail,
          updatedAt: nowIso,
        }),
        { merge: true }
      );

      await setDoc(
        doc(db, 'school_settings', settingsDocId),
        deepSanitizeFirestore({
          schoolCode: activeSchoolCode,
          schoolName: cleanName,
          schoolLogo: cleanLogo,
          logoUrl: cleanLogo,
          slogan: cleanSlogan,
          adminEmails: cleanAdmins,
          schoolDriveWebhookUrl: cleanDriveWebhook,
          schoolDriveSecretToken: cleanDriveToken,
          schoolDriveAccountEmail: cleanDriveEmail,
          updatedAt: nowIso,
        }),
        { merge: true }
      );

      if (onUpdateSchoolSettings) {
        onUpdateSchoolSettings({
          ...(schoolSettings || {
            principalEmail: currentUser?.email || cleanAdmins[0] || '',
            principalUid: currentUser?.uid || '',
          }),
          schoolCode: activeSchoolCode,
          schoolName: cleanName,
          schoolLogo: cleanLogo,
          logoUrl: cleanLogo,
          slogan: cleanSlogan,
          adminEmails: cleanAdmins,
          schoolDriveWebhookUrl: cleanDriveWebhook,
          schoolDriveSecretToken: cleanDriveToken,
          schoolDriveAccountEmail: cleanDriveEmail,
          updatedAt: nowIso,
        });
      }

      setSchoolConfig(nextConfig);
      setEditingConfig(false);
      setProfileSaveMsg('Profil & identiti sekolah berjaya dikemaskini dan dipaparkan serta-merta.');
      setTimeout(() => setProfileSaveMsg(null), 5000);
      await logAuditTrail('UPDATE', 0, configDocId, `Kemas kini profil & identiti sekolah (${activeSchoolCode}): ${cleanName}`);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `school_config/${scopedDocId(activeSchoolCode, 'default')}`);
    }
    setLoading(false);
  };

  // ==========================================
  // MODULE 2: Academic Year Manager
  // ==========================================
  const [newYear, setNewYear] = useState('');
  
  const addAcademicYear = async () => {
    if (!newYear || !/^\d{4}(\/\d{4})?$/.test(newYear)) {
      alert('Sila masukkan format sesi akademik yang betul (Contoh: 2026 atau 2026/2027)');
      return;
    }
    if (academicYears.some(y => y.year === newYear)) {
      alert('Sesi akademik ini sudah wujud!');
      return;
    }
    setLoading(true);
    try {
      const docId = scopedDocId(activeSchoolCode, newYear);
      const ref = doc(db, 'academic_years', docId);
      const payload: AcademicYearConfig = {
        id: docId,
        schoolCode: activeSchoolCode,
        year: newYear,
        status: 'historical'
      };
      await setDoc(ref, payload);
      setNewYear('');
      await logAuditTrail('CREATE', 0, docId, `Tambah sesi akademik baharu: ${newYear}`);
      await fetchAcademicYears();
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `academic_years/${newYear}`);
    }
    setLoading(false);
  };

  const setAcademicYearStatus = async (year: string, status: 'active' | 'historical') => {
    setLoading(true);
    try {
      if (status === 'active') {
        const batchPromises = academicYears.map(async (y) => {
          const docId = y.id || scopedDocId(activeSchoolCode, y.year);
          const ref = doc(db, 'academic_years', docId);
          await updateDoc(ref, { status: y.year === year ? 'active' : 'historical' });
        });
        await Promise.all(batchPromises);
      } else {
        const target = academicYears.find((y) => y.year === year);
        const docId = target?.id || scopedDocId(activeSchoolCode, year);
        await updateDoc(doc(db, 'academic_years', docId), { status: 'historical' });
      }
      await logAuditTrail('STATE_CHANGE', 0, year, `Tukar status sesi akademik ${year} kepada ${status}`);
      await fetchAcademicYears();
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `academic_years/${year}`);
    }
    setLoading(false);
  };

  // ==========================================
  // MODULE 3 & 4: Personnel Master & Governance
  // ==========================================
  const [editingTeacher, setEditingTeacher] = useState<PersonnelProfile | null>(null);
  const [showTeacherModal, setShowTeacherModal] = useState(false);
  const [teacherForm, setTeacherForm] = useState<Partial<PersonnelProfile>>({
    name: '', ic: '', gender: 'L', email: '', phone: '', employmentStatus: 'Tetap', teachingStatus: 'Aktif',
    isGuruPemulihan: false,
    portfolios: [], committees: [], coordinators: [], additionalResponsibilities: []
  });

  const [teacherAssignments, setTeacherAssignments] = useState<Omit<GovernanceAssignment, 'id' | 'personnelId' | 'personnelName'>[]>([]);
  const [govTypeInput, setGovTypeInput] = useState<'PORTFOLIO' | 'COMMITTEE' | 'COORDINATOR' | 'ADDITIONAL_RESPONSIBILITY'>('PORTFOLIO');
  const [govNameInput, setGovNameInput] = useState('');
  const [govRoleInput, setGovRoleInput] = useState<'CHAIR' | 'SECRETARY' | 'COMMITTEE_MEMBER' | 'COORDINATOR_LEAD' | 'OPERATIONAL_STAFF'>('COMMITTEE_MEMBER');
  const [govRaciInput, setGovRaciInput] = useState<'R' | 'A' | 'C' | 'I'>('R');

  const openTeacherModal = (teacher: PersonnelProfile | null) => {
    if (teacher) {
      setEditingTeacher(teacher);
      setTeacherForm({ ...teacher, isGuruPemulihan: Boolean((teacher as any).isGuruPemulihan) });
      // Load their governance assignments for the selected academic year
      const matching = governanceAssignments.filter(ga => ga.personnelId === teacher.id);
      setTeacherAssignments(matching.map(ga => ({
        academicYear: ga.academicYear,
        governanceType: ga.governanceType,
        entityName: ga.entityName,
        role: ga.role,
        raciRole: ga.raciRole,
        effectiveDate: ga.effectiveDate,
        status: ga.status,
        expiryDate: ga.expiryDate
      })));
    } else {
      setEditingTeacher(null);
      setTeacherForm({
        name: '', ic: '', gender: 'L', email: '', phone: '', employmentStatus: 'Tetap', teachingStatus: 'Aktif',
        isGuruPemulihan: false,
        portfolios: [], committees: [], coordinators: [], additionalResponsibilities: []
      });
      setTeacherAssignments([]);
    }
    setGovTypeInput('PORTFOLIO');
    setGovNameInput('');
    setGovRoleInput('COMMITTEE_MEMBER');
    setGovRaciInput('R');
    setShowTeacherModal(true);
  };

  const saveTeacher = async () => {
    if (!teacherForm.name || !teacherForm.ic || !teacherForm.email) {
      alert('Sila isikan nama, IC, dan e-mel DELIMa.');
      return;
    }
    setLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();

      // Store portfolio names in flat arrays for backward compatibility
      const pNames = teacherAssignments.filter(x => x.governanceType === 'PORTFOLIO').map(x => x.entityName);
      const cNames = teacherAssignments.filter(x => x.governanceType === 'COMMITTEE').map(x => x.entityName);
      const coNames = teacherAssignments.filter(x => x.governanceType === 'COORDINATOR').map(x => x.entityName);
      const rNames = teacherAssignments.filter(x => x.governanceType === 'ADDITIONAL_RESPONSIBILITY').map(x => x.entityName);

      // Route through server endpoint POST /api/core/personnel which generates staff_<UUID>
      const payload = {
        id: editingTeacher?.id || undefined,
        schoolCode: activeSchoolCode,
        name: teacherForm.name,
        ic: teacherForm.ic,
        email: teacherForm.email,
        gender: teacherForm.gender || 'L',
        staffFileNo: teacherForm.staffFileNo || '',
        grade: teacherForm.grade || '',
        position: teacherForm.position || 'GURU',
        datePlaced: teacherForm.datePlaced || '',
        dateAppointed: teacherForm.dateAppointed || '',
        dateConfirmed: teacherForm.dateConfirmed || '',
        majorOption: teacherForm.majorOption || '',
        minorOption: teacherForm.minorOption || '',
        datePensionStatus: teacherForm.datePensionStatus || '',
        datePension: teacherForm.datePension || '',
        dateNextPromotion: teacherForm.dateNextPromotion || '',
        phone: teacherForm.phone || '',
        apcReceived: teacherForm.apcReceived || '',
        employmentStatus: teacherForm.employmentStatus || 'Tetap',
        teachingStatus: teacherForm.teachingStatus || 'Aktif',
        isGuruPemulihan: Boolean(teacherForm.isGuruPemulihan),
        portfolios: pNames,
        committees: cNames,
        coordinators: coNames,
        additionalResponsibilities: rNames
      };

      let assignedId = editingTeacher?.id;
      try {
        const res = await fetch('/api/core/personnel', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken || ''}`
          },
          body: JSON.stringify(payload)
        });

        if (res.ok) {
          const resData = await parseResponseSafely(res, 'Gagal menyimpan maklumat guru.');
          assignedId = resData.id || assignedId;
        } else {
          console.warn('Core API save returned status', res.status, '- saving directly to client Firestore');
          assignedId = assignedId || scopedDocId(activeSchoolCode, payload.ic ? `staff_${payload.ic}` : `staff_${Date.now()}`);
          await setDoc(doc(db, 'personnel', assignedId), deepSanitizeFirestore({ ...payload, id: assignedId, schoolCode: activeSchoolCode }), { merge: true });
          await setDoc(doc(db, 'teachers', assignedId), deepSanitizeFirestore({ ...payload, id: assignedId, schoolCode: activeSchoolCode }), { merge: true });
        }
      } catch (postErr) {
        console.warn('Core API save failed, saving directly to client Firestore:', postErr);
        assignedId = assignedId || scopedDocId(activeSchoolCode, payload.ic ? `staff_${payload.ic}` : `staff_${Date.now()}`);
        await setDoc(doc(db, 'personnel', assignedId), deepSanitizeFirestore({ ...payload, id: assignedId, schoolCode: activeSchoolCode }), { merge: true });
        await setDoc(doc(db, 'teachers', assignedId), deepSanitizeFirestore({ ...payload, id: assignedId, schoolCode: activeSchoolCode }), { merge: true });
      }

      // Clean up old assignments for this teacher and academic year
      if (assignedId && selectedAcademicYear) {
        const oldQuery = query(
          collection(db, 'governance_assignments'), 
          where('personnelId', '==', assignedId),
          where('academicYear', '==', selectedAcademicYear)
        );
        const oldSnap = await getDocs(oldQuery);
        const deletePromises = oldSnap.docs
          .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
          .map(d => deleteDoc(d.ref));
        await Promise.all(deletePromises);

        // Save new sessional isolated governance assignments
        const savePromises = teacherAssignments.map(async (item) => {
          const gaId = scopedDocId(
            activeSchoolCode,
            `${assignedId}_${selectedAcademicYear.replace(/\//g, '-')}_${item.governanceType}_${item.entityName.toUpperCase().replace(/\s+/g, '_')}`
          );
          const gaRef = doc(db, 'governance_assignments', gaId);
          await setDoc(gaRef, deepSanitizeFirestore({
            id: gaId,
            schoolCode: activeSchoolCode,
            personnelId: assignedId,
            personnelName: teacherForm.name!.toUpperCase(),
            academicYear: selectedAcademicYear,
            governanceType: item.governanceType,
            entityName: item.entityName.toUpperCase(),
            role: item.role,
            raciRole: item.raciRole,
            effectiveDate: item.effectiveDate || new Date().toISOString().split('T')[0],
            status: 'ACTIVE'
          }));
        });
        await Promise.all(savePromises);
      }

      await logAuditTrail(
        editingTeacher ? 'UPDATE' : 'CREATE', 
        1, 
        assignedId || 'unknown', 
        `${editingTeacher ? 'Kemas kini' : 'Daftar'} guru ${teacherForm.name} beserta ${teacherAssignments.length} tugasan tadbir urus bagi Sesi ${selectedAcademicYear}`
      );

      setShowTeacherModal(false);
      await fetchPersonnel();
      if (selectedAcademicYear) {
        await fetchGovernanceAssignments(selectedAcademicYear);
      }
    } catch (e: any) {
      console.error('Error saving teacher profile:', e);
      alert(`Ralat menyimpan profil guru: ${e.message}`);
    }
    setLoading(false);
  };

  const deleteTeacher = async (teacher: PersonnelProfile) => {
    if (!confirm(`Adakah anda pasti mahu memadam profil guru ${teacher.name}? Semua tugasan tadbir urus yang dihubungkan juga akan dipadam.`)) return;
    setLoading(true);
    try {
      await deleteDoc(doc(db, 'personnel', teacher.id));
      await deleteDoc(doc(db, 'teachers', teacher.id));

      // Clean up governance assignments
      const oldQuery = query(collection(db, 'governance_assignments'), where('personnelId', '==', teacher.id));
      const oldSnap = await getDocs(oldQuery);
      const deletePromises = oldSnap.docs.map(d => deleteDoc(d.ref));
      await Promise.all(deletePromises);

      await logAuditTrail('DELETE', 1, teacher.id, `Padam profil guru ${teacher.name} beserta seluruh tugasan tadbir urusnya`);

      await fetchPersonnel();
      if (selectedAcademicYear) {
        await fetchGovernanceAssignments(selectedAcademicYear);
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, `personnel/${teacher.id}`);
    }
    setLoading(false);
  };

  // Sync Personnel to Attendance Users handler
  const [syncingPersonnelUsers, setSyncingPersonnelUsers] = useState(false);
  const [syncPersonnelSuccess, setSyncPersonnelSuccess] = useState<string | null>(null);

  const handleSyncPersonnelToUsers = async () => {
    setSyncingPersonnelUsers(true);
    setSyncPersonnelSuccess(null);
    try {
      // 1. Gather roster from current school's personnel state or Firestore (YCC3404 fallback only if legacy school)
      let roster = personnel && personnel.length > 0 ? personnel : [];
      if (roster.length === 0) {
        const pSnap = await getDocs(collection(db, 'personnel')).catch(() => null);
        const scopedPersonnel = pSnap ? pSnap.docs.filter(d => belongsToSchool(d.data() as any, activeSchoolCode)) : [];
        if (scopedPersonnel.length > 0) {
          roster = scopedPersonnel.map(d => ({ id: d.id, ...d.data() })) as any;
        } else if (isLegacyDefaultSchool(activeSchoolCode)) {
          const res = await fetch(`/api/personnel/official-roster?schoolCode=${encodeURIComponent(activeSchoolCode)}`).catch(() => null);
          if (res && res.ok) {
            const rData = await res.json();
            roster = rData.roster || [];
          }
        }
      }

      // 2. Direct client-side batch write into `users` collection scoped by activeSchoolCode
      let localSyncCount = 0;
      try {
        const usersSnap = await getDocs(collection(db, 'users')).catch(() => null);
        const existingUsersByEmail = new Map<string, any>();
        const existingUsersByIc = new Map<string, any>();
        const existingUsersById = new Map<string, any>();
        if (usersSnap) {
          usersSnap.forEach(d => {
            const u = d.data();
            if (!belongsToSchool(u as any, activeSchoolCode)) return;
            existingUsersById.set(d.id, { ...u, _docId: d.id });
            if (u.email) existingUsersByEmail.set(u.email.toLowerCase().trim(), { ...u, _docId: d.id });
            if ((u as any).ic) existingUsersByIc.set(String((u as any).ic).replace(/[^0-9]/g, ''), { ...u, _docId: d.id });
          });
        }

        const batch = writeBatch(db);
        for (const p of roster) {
          const pName = String((p as any).name || (p as any).nama || '').trim().toUpperCase();
          if (!pName) continue;
          const pEmail = String((p as any).email || '').toLowerCase().trim();
          const pIc = String((p as any).ic || '').replace(/[^0-9]/g, '');
          const pPosition = String((p as any).position || (p as any).jawatan || '').trim();
          const pCategory = String((p as any).category || '').toUpperCase().trim();
          const posUpper = pPosition.toUpperCase();
          const isGb = posUpper.includes('GURU BESAR') || posUpper === 'GB' || (p as any).leadershipRole === 'GURU_BESAR';
          const isAkp = pCategory === 'AKP' || posUpper.includes('PKA') || posUpper.includes('PPM') || posUpper.includes('PT') || posUpper.includes('PEMBANTU') || posUpper.includes('KERANI') || posUpper.includes('OPERASI');
          const resolvedRole = isGb ? 'PRINCIPAL' : (isAkp ? 'AKP' : 'GURU');
          const resolvedCat = isGb ? 'PRINCIPAL' : (isAkp ? 'AKP' : 'GURU');

          const matched = (pEmail && existingUsersByEmail.get(pEmail)) ||
                          (pIc && existingUsersByIc.get(pIc)) ||
                          existingUsersById.get(p.id);

          const baseStaffId = pIc ? `staff_${pIc}` : (p.id ? `staff_${p.id}` : `staff_${Date.now()}_${localSyncCount}`);
          const targetDocId = matched ? matched._docId : scopedDocId(activeSchoolCode, baseStaffId);
          const userRef = doc(db, 'users', targetDocId);

          const userPayload: any = {
            uid: matched ? (matched.uid || targetDocId) : targetDocId,
            schoolCode: activeSchoolCode,
            name: pName,
            email: pEmail,
            category: matched?.category || resolvedCat,
            role: matched?.role || resolvedRole,
            ic: pIc,
            phone: String((p as any).phone || (p as any).noTel || '').trim(),
            grade: String((p as any).grade || (p as any).gred || '').trim(),
            position: pPosition,
            staffFileNo: String((p as any).staffFileNo || (p as any).noFail || '').trim(),
            personnelId: p.id,
            active: true,
            isPreRegistered: matched ? (matched.isPreRegistered ?? (typeof matched.uid === 'string' && matched.uid.startsWith('staff_'))) : true,
            updatedAt: serverTimestamp(),
          };

          batch.set(userRef, deepSanitizeFirestore(userPayload), { merge: true });
          localSyncCount++;
        }

        if (localSyncCount > 0 && !isFirestoreWriteQuotaExhausted()) {
          await batch.commit().catch((err) => {
            markFirestoreWriteQuotaExhausted(err);
          });
        }
      } catch (clientSyncErr) {
        console.warn('Direct client sync note:', clientSyncErr);
      }

      // 3. Notify server endpoint
      let serverMessage: string | null = null;
      try {
        const idToken = await auth.currentUser?.getIdToken();
        const res = await fetch('/api/admin/sync-personnel-to-users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken || ''}`,
          },
          body: JSON.stringify({ schoolCode: activeSchoolCode }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data && data.message) {
            serverMessage = data.message;
          }
        }
      } catch (netErr) {
        console.warn('Server sync notification note:', netErr);
      }

      const count = localSyncCount || roster.length;
      setSyncPersonnelSuccess(serverMessage || `Penyelarasan berjaya: ${count} rekod personel telah diselaraskan ke dalam senarai Kehadiran Staf.`);
      setTimeout(() => setSyncPersonnelSuccess(null), 8000);
    } catch (e: any) {
      console.warn('Sync personnel error:', e);
      alert(`Ralat penyelarasan: ${e.message}`);
    } finally {
      setSyncingPersonnelUsers(false);
    }
  };

  // ==========================================
  // MODULE 5: Subject Allocation
  // ==========================================
  const [allocationForm, setAllocationForm] = useState<Partial<SubjectAllocation>>({
    teacherId: '', classId: '', subjectName: '', periodsPerWeek: 4, role: 'MAIN'
  });
  const [showAllocModal, setShowAllocModal] = useState(false);

  const saveAllocation = async () => {
    if (!allocationForm.teacherId || !allocationForm.classId || !allocationForm.subjectName) {
      alert('Sila pilih guru, kelas, dan subjek.');
      return;
    }
    setLoading(true);
    try {
      const selectedTeacher = personnel.find(p => p.id === allocationForm.teacherId);
      const selectedClass = classes.find(c => c.id === allocationForm.classId);
      
      if (!selectedTeacher || !selectedClass) {
        alert('Data guru atau kelas tidak sah.');
        setLoading(false);
        return;
      }

      // Rule T2: Class-Subject Solitary Main Teacher
      if (allocationForm.role === 'MAIN') {
        const hasMainTeacher = allocations.some(a => 
          a.classId === selectedClass.id &&
          a.subjectName.toUpperCase() === allocationForm.subjectName!.toUpperCase() &&
          a.role === 'MAIN'
        );
        if (hasMainTeacher) {
          alert(`Pelanggaran Peraturan T2: Subjek ${allocationForm.subjectName!.toUpperCase()} untuk Kelas ${selectedClass.name} sudah mempunyai Guru Utama (MAIN) bagi sesi ini!`);
          setLoading(false);
          return;
        }
      }

      const payload: Omit<SubjectAllocation, 'id'> = {
        schoolCode: activeSchoolCode,
        academicYear: selectedAcademicYear,
        teacherId: selectedTeacher.id,
        teacherName: selectedTeacher.name,
        classId: selectedClass.id,
        className: selectedClass.name,
        subjectName: allocationForm.subjectName.toUpperCase().trim(),
        periodsPerWeek: Number(allocationForm.periodsPerWeek || 4),
        role: allocationForm.role || 'MAIN'
      };

      // Rule T1: Weekly Workload Threshold Validation
      const currentPeriods = allocations
        .filter(a => a.teacherId === selectedTeacher.id)
        .reduce((sum, a) => sum + a.periodsPerWeek, 0);
      const proposedPeriods = Number(allocationForm.periodsPerWeek || 4);
      const totalPeriods = currentPeriods + proposedPeriods;

      if (totalPeriods >= 33) {
        // Trigger Administrator Override Flow
        setPendingAllocation({
          payload,
          totalPeriods,
          teacherName: selectedTeacher.name
        });
        setShowOverrideModal(true);
        setLoading(false);
        return;
      }

      const ref = await addDoc(collection(db, 'subject_allocations'), payload);
      await logAuditTrail('CREATE', 4, ref.id, `Daftar agihan tugas mengajar: ${selectedTeacher.name} mengajar ${payload.subjectName} di kelas ${selectedClass.name} (${payload.periodsPerWeek} period/minggu)`);

      setShowAllocModal(false);
      await fetchAllocations(selectedAcademicYear);
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'subject_allocations');
    }
    setLoading(false);
  };

  const confirmAllocationOverride = async () => {
    if (!overrideJustification.trim()) {
      alert('Sila masukkan justifikasi kelulusan pentadbir.');
      return;
    }
    setLoading(true);
    try {
      const { payload, totalPeriods, teacherName } = pendingAllocation;
      const ref = await addDoc(collection(db, 'subject_allocations'), payload);
      
      await logAuditTrail(
        'AUTHORIZE', 
        4, 
        ref.id, 
        `Pelepasan Pentadbir (Override): Tugas mengajar ${teacherName} melebihi had (Jumlah: ${totalPeriods} period). Justifikasi: "${overrideJustification.trim()}"`
      );

      setShowOverrideModal(false);
      setPendingAllocation(null);
      setOverrideJustification('');
      setShowAllocModal(false);
      await fetchAllocations(selectedAcademicYear);
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'subject_allocations');
    }
    setLoading(false);
  };

  const deleteAllocation = async (id: string) => {
    if (!confirm('Adakah anda pasti untuk memadam agihan subjek ini?')) return;
    setLoading(true);
    try {
      const alloc = allocations.find(a => a.id === id);
      await deleteDoc(doc(db, 'subject_allocations', id));
      
      if (alloc) {
        await logAuditTrail('DELETE', 4, id, `Padam agihan tugas mengajar: ${alloc.teacherName} mengajar ${alloc.subjectName} di kelas ${alloc.className}`);
      }

      await fetchAllocations(selectedAcademicYear);
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, `subject_allocations/${id}`);
    }
    setLoading(false);
  };

  // ==========================================
  // MODULE 7: Class Allocation & Auto-Sync (APDM + MySG)
  // ==========================================
  const [classForm, setClassForm] = useState<Partial<ClassConfig>>({
    name: '', yearGroup: 1, classTeacherId: ''
  });
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [showClassModal, setShowClassModal] = useState(false);
  const [isSyncingClasses, setIsSyncingClasses] = useState(false);
  const [classSyncMessage, setClassSyncMessage] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [selectedRosterClassKey, setSelectedRosterClassKey] = useState<string | null>(null);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterSelectedIds, setRosterSelectedIds] = useState<string[]>([]);
  const [rosterTargetSession, setRosterTargetSession] = useState('');
  const [rosterTargetClass, setRosterTargetClass] = useState('');
  const [isPromotingFromRoster, setIsPromotingFromRoster] = useState(false);

  const inferYearGroupFromClassName = (rawName: string, explicitYear?: number): number => {
    const num = Number(explicitYear);
    if (Number.isFinite(num) && num >= 0 && num <= 6 && explicitYear !== undefined && explicitYear !== null) {
      return num;
    }
    const upper = String(rawName || '').toUpperCase();
    if (upper.includes('PRA')) return 0;
    const match = upper.match(/\b([1-6])\b/) || upper.match(/TAHUN\s*([1-6])/);
    if (match) return Number(match[1]);
    return 1;
  };

  // Single Source of Truth: resolve Guru Kelas (Tahun 1..6) directly from Lantikan MySG
  const mysgGuruKelasByYear = useMemo(() => {
    const resolved = resolveMySGItemsWithPersonnel(mysgItems, personnel);
    const map = new Map<number, { teacherId: string; teacherName: string }>();
    for (const item of resolved) {
      if (!isGuruKelasItem(item)) continue;
      const grade = extractGuruKelasYearLevel(item);
      if (!grade || grade < 1 || grade > 6) continue;
      const cleanName = String(item.assignedTeacherName || '').replace(/\s+/g, ' ').trim().toUpperCase();
      if (!cleanName || cleanName === '-' || cleanName === 'TIADA' || cleanName === 'BELUM DIISI') continue;
      if (!map.has(grade)) {
        const matchedStaff = personnel.find(
          (p) =>
            (item.assignedTeacherId && p.id === item.assignedTeacherId) ||
            String(p.name || '').replace(/\s+/g, ' ').trim().toUpperCase() === cleanName
        );
        map.set(grade, {
          teacherId: matchedStaff?.id || item.assignedTeacherId || '',
          teacherName: cleanName,
        });
      }
    }

    // Also resolve Guru Prasekolah (yearGroup = 0) from personnel / MySG if present
    if (!map.has(0)) {
      const praItem = resolved.find((item) => {
        const text = `${item.jawatanRasmi || ''} ${item.jawatankuasaInduk || ''}`.toUpperCase();
        return text.includes('GURU PRASEKOLAH') && !text.includes('PENYELARAS');
      });
      if (praItem?.assignedTeacherName) {
        const cleanPra = String(praItem.assignedTeacherName).replace(/\s+/g, ' ').trim().toUpperCase();
        if (cleanPra && cleanPra !== '-' && cleanPra !== 'TIADA' && cleanPra !== 'BELUM DIISI') {
          map.set(0, { teacherId: praItem.assignedTeacherId || '', teacherName: cleanPra });
        }
      }
      if (!map.has(0)) {
        const praStaff = personnel.find((p) => {
          const pos = `${p.position || ''} ${p.majorOption || ''}`.toUpperCase();
          return pos.includes('GURU PRASEKOLAH') || pos.includes('PRASEKOLAH');
        });
        if (praStaff?.name) {
          map.set(0, { teacherId: praStaff.id, teacherName: String(praStaff.name).trim().toUpperCase() });
        }
      }
    }
    return map;
  }, [mysgItems, personnel]);

  const classStudentStats = useMemo(() => {
    const enrollmentsByClassName = new Map<string, Student[]>();
    const enrollmentsByYear = new Map<number, Student[]>();

    for (const st of activeEnrollments) {
      const normName = String(st.class || '').trim().toUpperCase();
      if (normName) {
        const list = enrollmentsByClassName.get(normName) || [];
        list.push(st);
        enrollmentsByClassName.set(normName, list);
      }
      const yg = inferYearGroupFromClassName(normName, st.year);
      const yList = enrollmentsByYear.get(yg) || [];
      yList.push(st);
      enrollmentsByYear.set(yg, yList);
    }

    const existingClassNames = new Set(
      classes.map((c) => String(c.name || '').trim().toUpperCase()).filter(Boolean)
    );

    const detectedMap = new Map<string, { name: string; yearGroup: number; count: number; fromMasterOnly: boolean }>();

    for (const st of activeEnrollments) {
      const normName = String(st.class || '').trim().toUpperCase();
      if (!normName) continue;
      const yg = inferYearGroupFromClassName(normName, st.year);
      const prev = detectedMap.get(normName);
      if (prev) prev.count += 1;
      else detectedMap.set(normName, { name: normName, yearGroup: yg, count: 1, fromMasterOnly: false });
    }

    // Also inspect student_master records tagged with the selectedAcademicYear that aren't enrolled yet
    const enrolledStudentIds = new Set(activeEnrollments.map((ae) => ae.student_id));
    const unlinkedMastersForSession = studentMasters.filter((sm) => {
      const smClass = String(sm.currentClass || '').trim().toUpperCase();
      const smYear = String(sm.academicYear || '').trim();
      return Boolean(smClass) && smYear === selectedAcademicYear && !enrolledStudentIds.has(sm.student_id);
    });

    for (const sm of unlinkedMastersForSession) {
      const normName = String(sm.currentClass || '').trim().toUpperCase();
      if (!normName) continue;
      const yg = inferYearGroupFromClassName(normName, sm.currentYear);
      const prev = detectedMap.get(normName);
      if (prev) prev.count += 1;
      else detectedMap.set(normName, { name: normName, yearGroup: yg, count: 1, fromMasterOnly: true });
    }

    const detectedStudentClasses = Array.from(detectedMap.values())
      .map((entry) => ({
        ...entry,
        alreadyExists: existingClassNames.has(entry.name),
      }))
      .sort((a, b) => a.yearGroup - b.yearGroup || a.name.localeCompare(b.name));

    const missingClassesCount = detectedStudentClasses.filter((d) => !d.alreadyExists).length;

    const otherSessionYears = Array.from(
      new Set(
        studentMasters
          .map((sm) => String(sm.academicYear || '').trim())
          .filter((y) => Boolean(y) && y !== selectedAcademicYear)
      )
    ).sort();

    const needsMySGTeacherSync = classes.filter((c) => {
      const mysgGk = mysgGuruKelasByYear.get(Number(c.yearGroup));
      if (!mysgGk) return false;
      const currentName = String(c.classTeacherName || '').replace(/\s+/g, ' ').trim().toUpperCase();
      return currentName !== mysgGk.teacherName || (mysgGk.teacherId && c.classTeacherId !== mysgGk.teacherId);
    }).length;

    return {
      enrollmentsByClassName,
      enrollmentsByYear,
      detectedStudentClasses,
      unlinkedMastersForSession,
      missingClassesCount,
      otherSessionYears,
      needsMySGTeacherSync,
    };
  }, [activeEnrollments, studentMasters, classes, selectedAcademicYear, mysgGuruKelasByYear]);

  const handleAutoSyncClassesFromStudentsAndMySG = async () => {
    if (!selectedAcademicYear) return;
    setIsSyncingClasses(true);
    setClassSyncMessage(null);
    try {
      const aySlug = selectedAcademicYear.replace(/\//g, '-');
      let createdClasses = 0;
      let updatedTeachers = 0;
      let linkedEnrollments = 0;

      // 1. If any student_master docs belong to selectedAcademicYear with a class but aren't in 'students', enroll them
      if (classStudentStats.unlinkedMastersForSession.length > 0) {
        let enrollBatch = writeBatch(db);
        let opCount = 0;
        for (const sm of classStudentStats.unlinkedMastersForSession) {
          const normClass = String(sm.currentClass || '').trim().toUpperCase();
          if (!normClass) continue;
          const yg = inferYearGroupFromClassName(normClass, sm.currentYear);
          const enrollId = scopedDocId(activeSchoolCode, `${sm.student_id}_${aySlug}`);
          enrollBatch.set(
            doc(db, 'students', enrollId),
            deepSanitizeFirestore({
              id: enrollId,
              schoolCode: activeSchoolCode,
              student_id: sm.student_id,
              apdmId: sm.apdmId || '',
              name: String(sm.name || '').toUpperCase(),
              class: normClass,
              year: yg,
              academic_year: selectedAcademicYear,
              gender: sm.gender || 'L',
              race: sm.race || 'Melayu',
              icNumber: sm.icNumber || '',
              maskedIc: sm.maskedIc || '',
              birthDate: sm.birthDate || '',
              birthYear: sm.birthYear || 0,
              age: sm.age || 0,
              guardianPhone: sm.guardian1?.mobilePhone || sm.guardian2?.mobilePhone || sm.phone || '',
              guardianName: sm.guardian1?.name || '',
            }),
            { merge: true }
          );
          linkedEnrollments++;
          opCount++;
          if (opCount >= 400) {
            await enrollBatch.commit();
            enrollBatch = writeBatch(db);
            opCount = 0;
          }
        }
        if (opCount > 0) {
          await enrollBatch.commit();
        }
      }

      // 2. Create missing classes detected from student enrollments
      const existingByName = new Map(
        classes.map((c) => [String(c.name || '').trim().toUpperCase(), c])
      );

      for (const det of classStudentStats.detectedStudentClasses) {
        if (existingByName.has(det.name)) continue;
        const classId = scopedDocId(activeSchoolCode, `${aySlug}_${det.name}`);
        const mysgGk = mysgGuruKelasByYear.get(det.yearGroup);
        const payload: ClassConfig = {
          id: classId,
          schoolCode: activeSchoolCode,
          name: det.name,
          academicYear: selectedAcademicYear,
          yearGroup: det.yearGroup,
          classTeacherId: mysgGk?.teacherId || '',
          classTeacherName: mysgGk?.teacherName || '',
        };
        await setDoc(doc(db, 'classes', classId), deepSanitizeFirestore(payload), { merge: true });
        createdClasses++;
      }

      // 3. Sync Guru Kelas on existing classes directly from Lantikan MySG (single source of truth)
      for (const c of classes) {
        const mysgGk = mysgGuruKelasByYear.get(Number(c.yearGroup));
        if (!mysgGk) continue;
        const currentName = String(c.classTeacherName || '').replace(/\s+/g, ' ').trim().toUpperCase();
        if (currentName !== mysgGk.teacherName || (mysgGk.teacherId && c.classTeacherId !== mysgGk.teacherId)) {
          await setDoc(
            doc(db, 'classes', c.id),
            deepSanitizeFirestore({
              classTeacherId: mysgGk.teacherId || '',
              classTeacherName: mysgGk.teacherName,
            }),
            { merge: true }
          );
          updatedTeachers++;
        }
      }

      await Promise.all([
        fetchClasses(selectedAcademicYear),
        fetchEnrollments(selectedAcademicYear),
      ]);

      if (createdClasses === 0 && updatedTeachers === 0 && linkedEnrollments === 0) {
        if (activeEnrollments.length === 0 && classStudentStats.otherSessionYears.length > 0) {
          setClassSyncMessage({
            type: 'info',
            text: `Tiada rekod murid ditemui untuk Sesi ${selectedAcademicYear}. Data murid APDM ditemui dalam Sesi ${classStudentStats.otherSessionYears.join(', ')} — sila tukar pilihan Sesi di penjuru atas.`,
          });
        } else {
          setClassSyncMessage({
            type: 'info',
            text: 'Semua senarai kelas dan Guru Kelas daripada MySG sudah pun segerak sepenuhnya.',
          });
        }
      } else {
        const parts: string[] = [];
        if (createdClasses > 0) parts.push(`${createdClasses} kelas baharu dijana dari data murid`);
        if (linkedEnrollments > 0) parts.push(`${linkedEnrollments} rekod murid dihubungkan ke sesi ini`);
        if (updatedTeachers > 0) parts.push(`${updatedTeachers} Guru Kelas disegerakkan dari Lantikan MySG`);
        await logAuditTrail('UPDATE', 3, selectedAcademicYear, `Auto-segerak Daftar Kelas Sesi ${selectedAcademicYear}: ${parts.join(', ')}.`);
        setClassSyncMessage({
          type: 'success',
          text: `Segerak berjaya: ${parts.join(' · ')}.`,
        });
      }
    } catch (e: any) {
      console.error('Auto-sync classes failed:', e);
      setClassSyncMessage({
        type: 'error',
        text: `Gagal menyegerakkan kelas: ${e?.message || 'Ralat pangkalan data.'}`,
      });
    } finally {
      setIsSyncingClasses(false);
    }
  };

  const openEditClassModal = (c: ClassConfig) => {
    const mysgGk = mysgGuruKelasByYear.get(Number(c.yearGroup));
    setEditingClassId(c.id);
    setClassForm({
      name: c.name,
      yearGroup: Number(c.yearGroup ?? 1),
      classTeacherId: mysgGk?.teacherId || c.classTeacherId || '',
    });
    setShowClassModal(true);
  };

  const saveClass = async () => {
    if (!classForm.name || !classForm.name.trim()) {
      setClassSyncMessage({ type: 'error', text: 'Sila masukkan nama kelas.' });
      return;
    }
    setLoading(true);
    try {
      const normalizedName = classForm.name.trim().toUpperCase();
      const classTeacher = personnel.find(p => p.id === classForm.classTeacherId);
      const classId = scopedDocId(
        activeSchoolCode,
        `${selectedAcademicYear.replace(/\//g, '-')}_${normalizedName}`
      );
      
      const payload: ClassConfig = {
        id: classId,
        schoolCode: activeSchoolCode,
        name: normalizedName,
        academicYear: selectedAcademicYear,
        yearGroup: Number(classForm.yearGroup ?? 1),
        classTeacherId: classTeacher?.id || '',
        classTeacherName: classTeacher?.name || ''
      };

      await setDoc(doc(db, 'classes', classId), deepSanitizeFirestore(payload), { merge: true });
      if (editingClassId && editingClassId !== classId) {
        await deleteDoc(doc(db, 'classes', editingClassId));
      }
      await logAuditTrail(
        editingClassId ? 'UPDATE' : 'CREATE',
        3,
        classId,
        `${editingClassId ? 'Kemas kini' : 'Daftar'} kelas: ${payload.name} (${payload.yearGroup === 0 ? 'Prasekolah' : `Tahun ${payload.yearGroup}`}) dengan Guru Kelas: ${payload.classTeacherName || 'Tiada'}`
      );
      
      setShowClassModal(false);
      setEditingClassId(null);
      await fetchClasses(selectedAcademicYear);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `classes/${classForm.name}`);
    }
    setLoading(false);
  };

  const deleteClass = async (c: ClassConfig) => {
    if (!confirm(`Adakah anda pasti mahu memadam kelas ${c.name}? Murid dalam kelas ini akan kehilangan penempatan kelas mereka.`)) return;
    setLoading(true);
    try {
      await deleteDoc(doc(db, 'classes', c.id));
      await logAuditTrail('DELETE', 3, c.id, `Padam kelas: ${c.name} (Tahun ${c.yearGroup})`);
      await fetchClasses(selectedAcademicYear);
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, `classes/${c.id}`);
    }
    setLoading(false);
  };

  // ==========================================
  // MODULE 6: Student Master & Promotion
  // ==========================================
  const [editingStudent, setEditingStudent] = useState<StudentMaster | null>(null);
  const [showStudentModal, setShowStudentModal] = useState(false);
  const [studentForm, setStudentForm] = useState<Partial<StudentMaster>>({
    student_id: '', name: '', gender: 'L', race: 'Melayu', phone: '', email: ''
  });
  const [studentFormClassPreset, setStudentFormClassPreset] = useState<string>('');

  const [enrollmentStudentId, setEnrollmentStudentId] = useState('');
  const [enrollmentClassId, setEnrollmentClassId] = useState('');
  const [showEnrollmentModal, setShowEnrollmentModal] = useState(false);

  const [studentActionMessage, setStudentActionMessage] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [promoClassFilter, setPromoClassFilter] = useState<string>('ALL');

  // Promotion States
  const [selectedPromoStudents, setSelectedPromoStudents] = useState<string[]>([]);
  const [promoTargetYear, setPromoTargetYear] = useState('');
  const [promoTargetClassId, setPromoTargetClassId] = useState('');
  const [promoClasses, setPromoClasses] = useState<ClassConfig[]>([]);

  // Auto-Naik Kelas States
  const [otherSessionCounts, setOtherSessionCounts] = useState<Array<{ year: string; count: number }>>([]);
  const [showAutoPromoteModal, setShowAutoPromoteModal] = useState(false);
  const [autoPromoSourceYear, setAutoPromoSourceYear] = useState('');
  const [autoPromoTargetYear, setAutoPromoTargetYear] = useState('');
  const [autoPromoIncludePrasekolah, setAutoPromoIncludePrasekolah] = useState(true);
  const [isAutoPromoting, setIsAutoPromoting] = useState(false);

  const formatYearLevelLabel = (year?: number | null): string => {
    const n = Number(year);
    if (!Number.isFinite(n) || n === 0) return 'Prasekolah';
    return `Tahun ${n}`;
  };

  const formatStudentIcDisplay = (
    record: { icNumber?: string; maskedIc?: string; student_id?: string },
    master?: { icNumber?: string; maskedIc?: string; student_id?: string }
  ): string => {
    const raw = String(
      record.icNumber || master?.icNumber || record.maskedIc || master?.maskedIc || ''
    ).trim();
    if (raw) {
      const digits = raw.replace(/\D/g, '');
      if (digits.length === 12) {
        return `${digits.slice(0, 6)}-${digits.slice(6, 8)}-${digits.slice(8)}`;
      }
      return raw;
    }
    const fallbackId = String(record.student_id || master?.student_id || '').trim();
    const idDigits = fallbackId.replace(/\D/g, '');
    if (idDigits.length === 12 && !fallbackId.toUpperCase().startsWith('APDM')) {
      return `${idDigits.slice(0, 6)}-${idDigits.slice(6, 8)}-${idDigits.slice(8)}`;
    }
    return fallbackId ? `Tiada IC` : '-';
  };

  useEffect(() => {
    // Pick sensible default target year (e.g., 2026 -> 2027) instead of falling back to an older year
    const currentNum = parseInt(String(selectedAcademicYear || ''), 10);
    if (Number.isFinite(currentNum)) {
      const nextYearStr = String(currentNum + 1);
      const hasNext = academicYears.some((ay) => ay.year === nextYearStr);
      if (hasNext) {
        setPromoTargetYear(nextYearStr);
      } else {
        setPromoTargetYear('');
      }
    }
    setSelectedPromoStudents([]);
    setPromoClassFilter('ALL');
  }, [selectedAcademicYear, academicYears]);

  // Detect student enrollments in other academic years whenever the current session has none
  useEffect(() => {
    if (activeSubTab !== 'students' || activeEnrollments.length > 0) {
      if (activeEnrollments.length > 0) setOtherSessionCounts([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(collection(db, 'students'));
        if (cancelled) return;
        const counts = new Map<string, number>();
        for (const d of snap.docs) {
          const data = d.data() as any;
          if (!belongsToSchool(data, activeSchoolCode)) continue;
          const yr = String(data.academic_year || '').trim();
          if (!yr || yr === selectedAcademicYear) continue;
          counts.set(yr, (counts.get(yr) || 0) + 1);
        }
        const sorted = Array.from(counts.entries())
          .map(([year, count]) => ({ year, count }))
          .sort((a, b) => b.year.localeCompare(a.year));
        setOtherSessionCounts(sorted);
      } catch (err) {
        console.warn('Could not scan other session enrollments:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [activeSubTab, activeEnrollments.length, activeSchoolCode, selectedAcademicYear]);

  useEffect(() => {
    if (promoTargetYear) {
      const q = query(collection(db, 'classes'), where('academicYear', '==', promoTargetYear));
      getDocs(q).then(snap => {
        setPromoClasses(
          snap.docs
            .filter(d => belongsToSchool(d.data() as any, activeSchoolCode))
            .map(d => ({ id: d.id, ...d.data() } as ClassConfig))
        );
      });
    } else {
      setPromoClasses([]);
    }
  }, [promoTargetYear, activeSchoolCode]);

  const filteredPromoEnrollments = useMemo(() => {
    if (promoClassFilter === 'ALL') return activeEnrollments;
    return activeEnrollments.filter(
      (ae) => String(ae.class || '').trim().toUpperCase() === promoClassFilter
    );
  }, [activeEnrollments, promoClassFilter]);

  const availableEnrollmentClassNames = useMemo(() => {
    return Array.from(
      new Set(
        activeEnrollments
          .map((ae) => String(ae.class || '').trim().toUpperCase())
          .filter(Boolean)
      )
    ).sort();
  }, [activeEnrollments]);

  const enrollmentByStudentId = useMemo(() => {
    const map = new Map<string, Student>();
    for (const ae of activeEnrollments) {
      map.set(ae.student_id, ae);
    }
    return map;
  }, [activeEnrollments]);

  const ensurePrasekolahClassDoc = async (targetYear: string): Promise<ClassConfig> => {
    const existing = classes.find(
      (c) => c.academicYear === targetYear && String(c.name || '').trim().toUpperCase() === 'PRASEKOLAH'
    );
    if (existing) return existing;
    const aySlug = targetYear.replace(/\//g, '-');
    const classId = scopedDocId(activeSchoolCode, `${aySlug}_PRASEKOLAH`);
    const payload: ClassConfig = {
      id: classId,
      schoolCode: activeSchoolCode,
      name: 'PRASEKOLAH',
      academicYear: targetYear,
      yearGroup: 0,
      classTeacherId: '',
      classTeacherName: '',
    };
    await setDoc(doc(db, 'classes', classId), deepSanitizeFirestore(payload), { merge: true });
    return payload;
  };

  // Combined class cards for Daftar Kelas: always includes Prasekolah card even before any student is added
  const daftarKelasCards = useMemo(() => {
    const sorted = [...classes].sort(
      (a, b) => Number(a.yearGroup ?? 0) - Number(b.yearGroup ?? 0) || a.name.localeCompare(b.name)
    );
    const hasPrasekolah = sorted.some(
      (c) => Number(c.yearGroup) === 0 || String(c.name || '').trim().toUpperCase().includes('PRA')
    );
    if (!hasPrasekolah) {
      const praTeacher = mysgGuruKelasByYear.get(0);
      sorted.unshift({
        id: '__PRASEKOLAH__',
        schoolCode: activeSchoolCode,
        name: 'PRASEKOLAH',
        academicYear: selectedAcademicYear,
        yearGroup: 0,
        classTeacherId: praTeacher?.teacherId || '',
        classTeacherName: praTeacher?.teacherName || '',
      });
    }
    return sorted;
  }, [classes, mysgGuruKelasByYear, activeSchoolCode, selectedAcademicYear]);

  const selectedRosterClass = useMemo(
    () => daftarKelasCards.find((c) => c.id === selectedRosterClassKey) || null,
    [daftarKelasCards, selectedRosterClassKey]
  );

  const selectedRosterStudents = useMemo(() => {
    if (!selectedRosterClass) return [];
    const normName = String(selectedRosterClass.name || '').trim().toUpperCase();
    const exact = classStudentStats.enrollmentsByClassName.get(normName) || [];
    if (exact.length > 0) {
      return [...exact].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    }
    if (Number(selectedRosterClass.yearGroup) === 0) {
      const praList = classStudentStats.enrollmentsByYear.get(0) || [];
      return [...praList].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    }
    return [];
  }, [selectedRosterClass, classStudentStats]);

  const filteredRosterStudents = useMemo(() => {
    const q = rosterSearch.trim().toUpperCase();
    if (!q) return selectedRosterStudents;
    const qDigits = q.replace(/\D/g, '');
    return selectedRosterStudents.filter((s) => {
      const master = studentMasters.find((m) => m.student_id === s.student_id);
      const icText = formatStudentIcDisplay(s, master);
      const icDigits = icText.replace(/\D/g, '');
      const rawHaystack = `${s.name || ''} ${icText} ${s.icNumber || ''} ${master?.icNumber || ''} ${s.student_id || ''} ${s.guardianPhone || ''}`.toUpperCase();
      return rawHaystack.includes(q) || (qDigits.length >= 3 && icDigits.includes(qDigits));
    });
  }, [selectedRosterStudents, rosterSearch, studentMasters]);

  const selectRosterClassCard = (cls: ClassConfig) => {
    if (selectedRosterClassKey === cls.id) {
      setSelectedRosterClassKey(null);
      setRosterSelectedIds([]);
      setRosterSearch('');
      return;
    }
    setSelectedRosterClassKey(cls.id);
    setRosterSelectedIds([]);
    setRosterSearch('');
    const curSessionNum = parseInt(String(selectedAcademicYear || ''), 10);
    setRosterTargetSession(Number.isFinite(curSessionNum) ? String(curSessionNum + 1) : selectedAcademicYear);
    const yg = inferYearGroupFromClassName(cls.name, cls.yearGroup);
    if (yg === 0) setRosterTargetClass('TAHUN 1');
    else if (yg >= 1 && yg <= 5) setRosterTargetClass(`TAHUN ${yg + 1}`);
    else setRosterTargetClass('__ALUMNI__');
  };

  const handleRosterPromoteStudents = async () => {
    if (!selectedRosterClass || rosterSelectedIds.length === 0) {
      setClassSyncMessage({ type: 'error', text: 'Sila pilih sekurang-kurangnya seorang murid untuk naik kelas.' });
      return;
    }
    const targetSession = rosterTargetSession.trim() || selectedAcademicYear;
    const targetClassRaw = rosterTargetClass.trim().toUpperCase();
    if (!targetClassRaw) {
      setClassSyncMessage({ type: 'error', text: 'Sila pilih kelas sasaran.' });
      return;
    }

    const isAlumni = targetClassRaw === '__ALUMNI__';
    const isSameSession = targetSession === selectedAcademicYear;
    const targetYearGroup = isAlumni ? 6 : inferYearGroupFromClassName(targetClassRaw);
    const dstSlug = targetSession.replace(/\//g, '-');

    const chosenStudents = selectedRosterStudents.filter((s) =>
      rosterSelectedIds.includes(s.student_id)
    );
    if (chosenStudents.length === 0) return;

    setIsPromotingFromRoster(true);
    setClassSyncMessage(null);
    try {
      // Ensure target academic year exists if promoting cross-session
      if (!isAlumni && !isSameSession && !academicYears.some((y) => y.year === targetSession)) {
        const ayId = scopedDocId(activeSchoolCode, dstSlug);
        await setDoc(
          doc(db, 'academic_years', ayId),
          deepSanitizeFirestore({
            id: ayId,
            schoolCode: activeSchoolCode,
            year: targetSession,
            startDate: `${targetSession}-01-01`,
            endDate: `${targetSession}-12-31`,
            status: 'ACTIVE',
          }),
          { merge: true }
        );
      }

      // Ensure target class exists in Firestore
      if (!isAlumni) {
        const classDocId = scopedDocId(activeSchoolCode, `${dstSlug}_${targetClassRaw}`);
        const classSnap = await getDoc(doc(db, 'classes', classDocId));
        if (!classSnap.exists()) {
          await setDoc(
            doc(db, 'classes', classDocId),
            deepSanitizeFirestore({
              id: classDocId,
              schoolCode: activeSchoolCode,
              name: targetClassRaw,
              academicYear: targetSession,
              yearGroup: targetYearGroup,
              classTeacherId: '',
              classTeacherName: '',
            }),
            { merge: true }
          );
        }
      }

      let batch = writeBatch(db);
      let opCount = 0;

      for (const st of chosenStudents) {
        if (isAlumni) {
          batch.set(
            doc(db, 'student_master', st.student_id),
            deepSanitizeFirestore({
              currentClass: 'TAMAT SEKOLAH (ALUMNI)',
              currentYear: 6,
              status: 'ALUMNI',
            }),
            { merge: true }
          );
          opCount += 1;
        } else {
          const enrollDocId = isSameSession
            ? st.id
            : scopedDocId(activeSchoolCode, `${st.student_id}_${dstSlug}`);
          batch.set(
            doc(db, 'students', enrollDocId),
            deepSanitizeFirestore({
              id: enrollDocId,
              schoolCode: activeSchoolCode,
              student_id: st.student_id,
              apdmId: st.apdmId || '',
              name: st.name,
              gender: st.gender || 'L',
              race: st.race || 'Melayu',
              icNumber: st.icNumber || '',
              maskedIc: st.maskedIc || '',
              birthDate: st.birthDate || '',
              birthYear: st.birthYear || 0,
              age: st.age || 0,
              guardianPhone: st.guardianPhone || '',
              guardianName: st.guardianName || '',
              class: targetClassRaw,
              year: targetYearGroup,
              academic_year: targetSession,
            }),
            { merge: true }
          );
          batch.set(
            doc(db, 'student_master', st.student_id),
            deepSanitizeFirestore({
              currentClass: targetClassRaw,
              currentYear: targetYearGroup,
              academicYear: targetSession,
            }),
            { merge: true }
          );
          opCount += 2;
        }

        if (opCount >= 380) {
          await batch.commit();
          batch = writeBatch(db);
          opCount = 0;
        }
      }

      if (opCount > 0) {
        await batch.commit();
      }

      await logAuditTrail(
        'STATE_CHANGE',
        3,
        selectedAcademicYear,
        isAlumni
          ? `Tamatkan persekolahan ${chosenStudents.length} murid dari ${selectedRosterClass.name} (${selectedAcademicYear}).`
          : `${isSameSession ? 'Pindah kelas' : 'Naik kelas'} ${chosenStudents.length} murid dari ${selectedRosterClass.name} (${selectedAcademicYear}) → ${targetClassRaw} (${targetSession}).`
      );

      setRosterSelectedIds([]);
      setClassSyncMessage({
        type: 'success',
        text: isAlumni
          ? `Berjaya menandakan ${chosenStudents.length} murid ${selectedRosterClass.name} sebagai Tamat Sekolah (Alumni). Rekod sesi ${selectedAcademicYear} kekal terpelihara.`
          : `Berjaya ${isSameSession ? 'memindahkan' : 'menaikkan'} ${chosenStudents.length} murid dari ${selectedRosterClass.name} ke ${targetClassRaw} (Sesi ${targetSession}).`,
      });
    } catch (err: any) {
      console.error('Roster promotion error:', err);
      setClassSyncMessage({
        type: 'error',
        text: `Gagal memproses naik kelas: ${err?.message || 'Ralat tidak diketahui.'}`,
      });
    } finally {
      setIsPromotingFromRoster(false);
    }
  };

  const openStudentModal = (student: StudentMaster | null, presetClass: string = '') => {
    if (student) {
      setEditingStudent(student);
      setStudentForm(student);
      setStudentFormClassPreset('');
    } else {
      setEditingStudent(null);
      setStudentForm({
        student_id: '', name: '', gender: 'L', race: 'Melayu', phone: '', email: ''
      });
      setStudentFormClassPreset(presetClass);
    }
    setShowStudentModal(true);
  };

  const openAutoPromoteModal = (defaultSource?: string, defaultTarget?: string) => {
    const fallbackSrc =
      defaultSource ||
      (activeEnrollments.length > 0
        ? selectedAcademicYear
        : otherSessionCounts[0]?.year || selectedAcademicYear);
    const srcNum = parseInt(fallbackSrc, 10);
    const fallbackTarget =
      defaultTarget ||
      (activeEnrollments.length === 0 && fallbackSrc !== selectedAcademicYear
        ? selectedAcademicYear
        : Number.isFinite(srcNum)
        ? String(srcNum + 1)
        : '');
    setAutoPromoSourceYear(fallbackSrc);
    setAutoPromoTargetYear(fallbackTarget);
    setAutoPromoIncludePrasekolah(true);
    setShowAutoPromoteModal(true);
  };

  const saveStudentMaster = async () => {
    if (!studentForm.name || !studentForm.student_id) {
      setStudentActionMessage({ type: 'error', text: 'Sila masukkan ID Murid dan Nama.' });
      return;
    }
    setLoading(true);
    try {
      const rawId = studentForm.student_id.toUpperCase().trim();
      const sId = editingStudent ? rawId : scopedDocId(activeSchoolCode, rawId);
      const upperName = studentForm.name.trim().toUpperCase();

      let targetClassPayload: ClassConfig | null = null;
      if (!editingStudent && studentFormClassPreset) {
        if (studentFormClassPreset === '__PRASEKOLAH__') {
          targetClassPayload = await ensurePrasekolahClassDoc(selectedAcademicYear);
        } else {
          targetClassPayload = classes.find((c) => c.id === studentFormClassPreset) || null;
        }
      }

      const masterUpdate: Record<string, any> = {
        ...studentForm,
        name: upperName,
        schoolCode: activeSchoolCode,
        student_id: sId,
      };
      if (targetClassPayload) {
        masterUpdate.currentClass = targetClassPayload.name;
        masterUpdate.currentYear = targetClassPayload.yearGroup;
        masterUpdate.academicYear = selectedAcademicYear;
      }

      await setDoc(doc(db, 'student_master', sId), deepSanitizeFirestore(masterUpdate), { merge: true });

      if (targetClassPayload) {
        const enrollId = scopedDocId(activeSchoolCode, `${sId}_${selectedAcademicYear.replace(/\//g, '-')}`);
        await setDoc(doc(db, 'students', enrollId), deepSanitizeFirestore({
          id: enrollId,
          schoolCode: activeSchoolCode,
          student_id: sId,
          name: upperName,
          gender: studentForm.gender || 'L',
          race: studentForm.race || 'Melayu',
          class: targetClassPayload.name,
          year: targetClassPayload.yearGroup,
          academic_year: selectedAcademicYear,
          guardianPhone: studentForm.phone || '',
        }), { merge: true });
      }

      await logAuditTrail(
        editingStudent ? 'UPDATE' : 'CREATE',
        1,
        sId,
        `${editingStudent ? 'Kemas kini' : 'Daftar'} profil murid master: ${upperName} (ID: ${sId})${
          targetClassPayload ? ` · Kelas: ${targetClassPayload.name} (${selectedAcademicYear})` : ''
        }`
      );

      setShowStudentModal(false);
      setStudentFormClassPreset('');
      setStudentActionMessage({
        type: 'success',
        text: targetClassPayload
          ? `Berjaya mendaftar ${upperName} terus ke kelas ${targetClassPayload.name} (Sesi ${selectedAcademicYear}).`
          : `Profil murid ${upperName} berjaya disimpan.`,
      });
      await Promise.all([
        fetchClasses(selectedAcademicYear),
        fetchEnrollments(selectedAcademicYear),
      ]);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `student_master/${studentForm.student_id}`);
    }
    setLoading(false);
  };

  const saveClassEnrollment = async () => {
    if (!enrollmentStudentId || !enrollmentClassId) {
      setStudentActionMessage({ type: 'error', text: 'Sila pilih murid dan kelas.' });
      return;
    }
    setLoading(true);
    try {
      const master = studentMasters.find(s => s.student_id === enrollmentStudentId);
      const targetClass =
        enrollmentClassId === '__PRASEKOLAH__'
          ? await ensurePrasekolahClassDoc(selectedAcademicYear)
          : classes.find(c => c.id === enrollmentClassId);
      if (!master || !targetClass) {
        setStudentActionMessage({ type: 'error', text: 'Ralat data murid atau kelas tidak ditemui.' });
        setLoading(false);
        return;
      }

      // Add to standard 'students' collection (enrollment)
      const enrollId = scopedDocId(activeSchoolCode, `${master.student_id}_${selectedAcademicYear.replace(/\//g, '-')}`);
      await setDoc(doc(db, 'students', enrollId), deepSanitizeFirestore({
        id: enrollId,
        schoolCode: activeSchoolCode,
        student_id: master.student_id,
        apdmId: master.apdmId || '',
        name: master.name,
        gender: master.gender,
        race: master.race,
        icNumber: master.icNumber || '',
        maskedIc: master.maskedIc || '',
        birthDate: master.birthDate || '',
        birthYear: master.birthYear || 0,
        age: master.age || 0,
        guardianPhone: master.guardian1?.mobilePhone || master.guardian2?.mobilePhone || master.phone || '',
        guardianName: master.guardian1?.name || '',
        class: targetClass.name,
        year: targetClass.yearGroup,
        academic_year: selectedAcademicYear
      }), { merge: true });

      await setDoc(doc(db, 'student_master', master.student_id), deepSanitizeFirestore({
        currentClass: targetClass.name,
        currentYear: targetClass.yearGroup,
        academicYear: selectedAcademicYear,
      }), { merge: true });

      await logAuditTrail(
        'CREATE',
        5,
        enrollId,
        `Hubungkan kelas murid: ${master.name} (ID: ${master.student_id}) ke kelas ${targetClass.name} bagi Sesi ${selectedAcademicYear}`
      );

      setShowEnrollmentModal(false);
      setEnrollmentStudentId('');
      setEnrollmentClassId('');
      setStudentActionMessage({
        type: 'success',
        text: `${master.name} berjaya ditempatkan ke kelas ${targetClass.name} (Sesi ${selectedAcademicYear}).`,
      });
      await Promise.all([
        fetchClasses(selectedAcademicYear),
        fetchEnrollments(selectedAcademicYear),
      ]);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `students/${enrollmentStudentId}`);
    }
    setLoading(false);
  };

  const handlePromoteStudents = async () => {
    if (selectedPromoStudents.length === 0 || !promoTargetYear || !promoTargetClassId) {
      setStudentActionMessage({
        type: 'error',
        text: 'Sila pilih murid, sesi akademik sasaran, dan kelas sasaran.',
      });
      return;
    }
    setLoading(true);
    try {
      const targetClass = promoClasses.find(c => c.id === promoTargetClassId);
      if (!targetClass) {
        setStudentActionMessage({ type: 'error', text: 'Kelas sasaran tidak sah.' });
        setLoading(false);
        return;
      }

      const targetSlug = promoTargetYear.replace(/\//g, '-');
      let batch = writeBatch(db);
      let opCount = 0;

      for (const studentId of selectedPromoStudents) {
        const enrollment = activeEnrollments.find(e => e.student_id === studentId);
        if (!enrollment) continue;

        const enrollId = scopedDocId(activeSchoolCode, `${studentId}_${targetSlug}`);
        batch.set(doc(db, 'students', enrollId), deepSanitizeFirestore({
          id: enrollId,
          schoolCode: activeSchoolCode,
          student_id: studentId,
          apdmId: enrollment.apdmId || '',
          name: enrollment.name,
          gender: enrollment.gender || 'L',
          race: enrollment.race || 'Melayu',
          icNumber: enrollment.icNumber || '',
          maskedIc: enrollment.maskedIc || '',
          birthDate: enrollment.birthDate || '',
          birthYear: enrollment.birthYear || 0,
          age: enrollment.age || 0,
          guardianPhone: enrollment.guardianPhone || '',
          guardianName: enrollment.guardianName || '',
          class: targetClass.name,
          year: targetClass.yearGroup,
          academic_year: promoTargetYear
        }), { merge: true });
        batch.set(doc(db, 'student_master', studentId), deepSanitizeFirestore({
          currentClass: targetClass.name,
          currentYear: targetClass.yearGroup,
          academicYear: promoTargetYear,
        }), { merge: true });
        opCount += 2;
        if (opCount >= 400) {
          await batch.commit();
          batch = writeBatch(db);
          opCount = 0;
        }
      }
      if (opCount > 0) {
        await batch.commit();
      }
      
      await logAuditTrail(
        'STATE_CHANGE',
        5,
        promoTargetYear,
        `Menaikkan/memindahkan kelas berkelompok untuk ${selectedPromoStudents.length} murid ke Sesi ${promoTargetYear} (${targetClass.name})`
      );

      setStudentActionMessage({
        type: 'success',
        text: `Berjaya menaikkan ${selectedPromoStudents.length} murid ke Sesi ${promoTargetYear} (${targetClass.name}). Rekod sesi asal kekal terpelihara.`,
      });
      setSelectedPromoStudents([]);
      setPromoTargetClassId('');
      await fetchEnrollments(selectedAcademicYear);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, 'promotion_batch');
    }
    setLoading(false);
  };

  const handleExecuteAutoPromote = async () => {
    const srcYear = autoPromoSourceYear.trim();
    const dstYear = autoPromoTargetYear.trim();
    if (!srcYear || !dstYear || srcYear === dstYear) {
      setStudentActionMessage({
        type: 'error',
        text: 'Sila pilih Sesi Asal dan Sesi Sasaran yang berbeza.',
      });
      return;
    }

    setIsAutoPromoting(true);
    setStudentActionMessage(null);
    try {
      const q = query(collection(db, 'students'), where('academic_year', '==', srcYear));
      const snap = await getDocs(q);
      const sourceEnrollments = snap.docs
        .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
        .map((d) => ({ id: d.id, ...d.data() } as Student));

      if (sourceEnrollments.length === 0) {
        setStudentActionMessage({
          type: 'info',
          text: `Tiada rekod murid ditemui dalam Sesi ${srcYear} untuk dinaikkan kelas.`,
        });
        setShowAutoPromoteModal(false);
        return;
      }

      const dstSlug = dstYear.replace(/\//g, '-');
      const neededClasses = new Map<string, number>();
      let promotedCount = 0;
      let graduatedCount = 0;

      // Ensure target academic year exists in academic_years list
      if (!academicYears.some((ay) => ay.year === dstYear)) {
        await setDoc(
          doc(db, 'academic_years', scopedDocId(activeSchoolCode, dstSlug)),
          deepSanitizeFirestore({
            year: dstYear,
            schoolCode: activeSchoolCode,
            status: 'ACTIVE',
          }),
          { merge: true }
        );
      }

      let batch = writeBatch(db);
      let opCount = 0;

      for (const st of sourceEnrollments) {
        const curYear = inferYearGroupFromClassName(st.class, st.year);
        if (curYear >= 6) {
          graduatedCount++;
          continue;
        }
        let nextYear = curYear + 1;
        let nextClass = `TAHUN ${nextYear}`;
        if (curYear === 0 && !autoPromoIncludePrasekolah) {
          nextYear = 0;
          nextClass = 'PRASEKOLAH';
        }
        neededClasses.set(nextClass, nextYear);

        const enrollId = scopedDocId(activeSchoolCode, `${st.student_id}_${dstSlug}`);
        batch.set(
          doc(db, 'students', enrollId),
          deepSanitizeFirestore({
            id: enrollId,
            schoolCode: activeSchoolCode,
            student_id: st.student_id,
            apdmId: st.apdmId || '',
            name: st.name,
            gender: st.gender || 'L',
            race: st.race || 'Melayu',
            icNumber: st.icNumber || '',
            maskedIc: st.maskedIc || '',
            birthDate: st.birthDate || '',
            birthYear: st.birthYear || 0,
            age: st.age || 0,
            guardianPhone: st.guardianPhone || '',
            guardianName: st.guardianName || '',
            class: nextClass,
            year: nextYear,
            academic_year: dstYear,
          }),
          { merge: true }
        );
        batch.set(
          doc(db, 'student_master', st.student_id),
          deepSanitizeFirestore({
            currentClass: nextClass,
            currentYear: nextYear,
            academicYear: dstYear,
          }),
          { merge: true }
        );
        promotedCount++;
        opCount += 2;
        if (opCount >= 380) {
          await batch.commit();
          batch = writeBatch(db);
          opCount = 0;
        }
      }

      if (opCount > 0) {
        await batch.commit();
      }

      // Auto-register missing target session classes so Daftar Kelas stays synced
      if (neededClasses.size > 0) {
        const cBatch = writeBatch(db);
        let cOps = 0;
        for (const [clsName, yg] of neededClasses.entries()) {
          const classId = scopedDocId(activeSchoolCode, `${dstSlug}_${clsName}`);
          const classRef = doc(db, 'classes', classId);
          const classSnap = await getDoc(classRef);
          if (!classSnap.exists()) {
            cBatch.set(
              classRef,
              deepSanitizeFirestore({
                id: classId,
                schoolCode: activeSchoolCode,
                name: clsName,
                academicYear: dstYear,
                yearGroup: yg,
                classTeacherId: '',
                classTeacherName: '',
              }),
              { merge: true }
            );
            cOps++;
          }
        }
        if (cOps > 0) {
          await cBatch.commit();
        }
      }

      await logAuditTrail(
        'STATE_CHANGE',
        5,
        `${srcYear}->${dstYear}`,
        `Auto-Naik Kelas Pintar (${srcYear} → ${dstYear}): ${promotedCount} murid dinaikkan, ${graduatedCount} murid Tahun 6 tamat.`
      );

      setShowAutoPromoteModal(false);
      setStudentActionMessage({
        type: 'success',
        text: `Auto-Naik Kelas (${srcYear} → ${dstYear}) berjaya! ${promotedCount} murid telah ditempatkan ke kelas baharu${
          graduatedCount > 0 ? ` (${graduatedCount} murid Tahun 6 tamat sekolah dan kekal dalam sejarah ${srcYear})` : ''
        }.`,
      });
      await fetchAcademicYears();
      if (selectedAcademicYear !== dstYear) {
        setSelectedAcademicYear(dstYear);
      } else {
        await Promise.all([
          fetchClasses(dstYear),
          fetchEnrollments(dstYear),
        ]);
      }
    } catch (e: any) {
      console.error('Auto-promote error:', e);
      setStudentActionMessage({
        type: 'error',
        text: `Gagal melaksanakan Auto-Naik Kelas: ${e?.message || 'Ralat pangkalan data.'}`,
      });
    } finally {
      setIsAutoPromoting(false);
    }
  };

  // ==========================================
  // ==========================================
  // MODULE 8A: Direct Guru Google Sheet Import (Step 1 SSOT)
  // ==========================================
  const [importMode, setImportMode] = useState<'google_sheet_guru' | 'apdm_student' | 'ids_text'>('apdm_student');
  const [guruSheetUrl, setGuruSheetUrl] = useState('');
  const [guruCsvData, setGuruCsvData] = useState('');
  const [guruFileName, setGuruFileName] = useState('');
  const [guruPreviewResponse, setGuruPreviewResponse] = useState<GuruImportPreviewResponse | null>(null);
  const [guruImportLoading, setGuruImportLoading] = useState(false);
  const [guruImportError, setGuruImportError] = useState<string | null>(null);
  const [guruCommitResult, setGuruCommitResult] = useState<{ committedCount: number; sessionId: string } | null>(null);

  // Application-Native Confirmation Modal & In-View Status State
  const [showGuruCommitModal, setShowGuruCommitModal] = useState(false);
  const [guruCommitConfirmedCheckbox, setGuruCommitConfirmedCheckbox] = useState(false);
  const [isCommittingGuru, setIsCommittingGuru] = useState(false);
  const [guruCommitError, setGuruCommitError] = useState<{ title: string; message: string; details?: string; target?: any } | null>(null);
  const [guruCommitSuccess, setGuruCommitSuccess] = useState<{ sessionId: string; committedCount: number; target: string } | null>(null);

  // APDM Student Import States (Hoisted for Auto-Detection Routing)
  const [apdmFileName, setApdmFileName] = useState('');
  const [apdmFileBase64, setApdmFileBase64] = useState('');
  const [apdmLoading, setApdmLoading] = useState(false);
  const [apdmError, setApdmError] = useState<string | null>(null);
  const [apdmPreviewResponse, setApdmPreviewResponse] = useState<ApdmStudentImportPreviewResponse | null>(null);
  const [sixYearOldPromotionMap, setSixYearOldPromotionMap] = useState<Record<string, boolean>>({});
  const [showApdmCommitModal, setShowApdmCommitModal] = useState(false);
  const [apdmCommitConfirmedCheckbox, setApdmCommitConfirmedCheckbox] = useState(false);
  const [isCommittingApdm, setIsCommittingApdm] = useState(false);
  const [apdmCommitError, setApdmCommitError] = useState<{ title: string; message: string; details?: string } | null>(null);
  const [apdmCommitSuccess, setApdmCommitSuccess] = useState<{ sessionId: string; committedCount: number; target: string } | null>(null);
  const [activeProfileStudentId, setActiveProfileStudentId] = useState<string | null>(null);

  const executeApdmPreviewWithData = async (base64Payload: string, fileNamePayload: string) => {
    if (!base64Payload) {
      setApdmError('Sila pilih fail APDM (.xlsx) terlebih dahulu.');
      return;
    }
    setApdmLoading(true);
    setApdmError(null);
    setApdmCommitSuccess(null);
    setApdmCommitError(null);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/import/apdm-student-preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken || ''}`,
        },
        body: JSON.stringify({
          excelBase64: base64Payload,
          academicYear: selectedAcademicYear || '2026',
          fileName: fileNamePayload || `${activeSchoolCode}_APDM_Murid.xlsx`,
          schoolCode: activeSchoolCode,
        }),
      });

      const data = await parseResponseSafely(res, 'Ralat memproses fail APDM Murid.');
      if (data && data.summary && Array.isArray(data.rows)) {
        setApdmPreviewResponse(data);
        const initial6YoMap: Record<string, boolean> = {};
        if (Array.isArray(data.sixYearsOldStudents)) {
          data.sixYearsOldStudents.forEach((st: any) => {
            initial6YoMap[st.rowId] = false;
          });
        }
        setSixYearOldPromotionMap(initial6YoMap);
      } else {
        throw new Error(data?.message || data?.error || 'Format data pra-tonton APDM tidak sah.');
      }
    } catch (err: any) {
      console.warn('APDM preview error:', err);
      setApdmError(err.message || 'Gagal menjana pra-tonton APDM Murid.');
    } finally {
      setApdmLoading(false);
    }
  };

  const handleGuruSheetFetch = async () => {
    if (!guruSheetUrl.trim() && !guruCsvData.trim()) {
      setGuruImportError('Sila masukkan pautan Google Sheets yang sah atau muat naik fail CSV/XLSX.');
      return;
    }
    setGuruImportLoading(true);
    setGuruImportError(null);
    setGuruCommitResult(null);
    setGuruCommitSuccess(null);
    setGuruCommitError(null);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/import/guru-preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken || ''}`,
        },
        body: JSON.stringify({
          sheetUrl: guruSheetUrl.trim() || undefined,
          csvData: guruCsvData.trim() || undefined,
          schoolCode: activeSchoolCode,
        }),
      });

      const data = await parseResponseSafely(res, 'Ralat menjana pra-tonton import guru.');
      if (data && data.summary && Array.isArray(data.rows)) {
        setGuruPreviewResponse(data);
      } else {
        throw new Error(data?.message || data?.error || 'Format data pra-tonton tidak sah atau tidak lengkap.');
      }
    } catch (err: any) {
      console.warn('Guru preview fetch error:', err);
      setGuruImportError(err.message || 'Gagal mencapai sumber Google Sheets.');
    } finally {
      setGuruImportLoading(false);
    }
  };

  const handleGuruFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGuruFileName(file.name);
    setGuruImportError(null);

    const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');
    const reader = new FileReader();

    if (isExcel) {
      reader.onload = (event) => {
        try {
          const buffer = event.target?.result as ArrayBuffer;
          const workbook = XLSX.read(buffer, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          if (!firstSheetName) {
            setGuruImportError('Fail Excel tidak mengandungi sebarang lembaran kerja.');
            return;
          }
          const worksheet = workbook.Sheets[firstSheetName];
          const csvText = XLSX.utils.sheet_to_csv(worksheet);

          // AUTO-DETECT APDM STUDENT FILE (Prevent routing student XLSX to Guru parser)
          const upperHeaderCheck = (csvText.slice(0, 5000) + ' ' + file.name).toUpperCase();
          const isStudentApdm = 
            upperHeaderCheck.includes('ID MURID') ||
            upperHeaderCheck.includes('PENJAGA 1') ||
            upperHeaderCheck.includes('TAHUN / TINGKATAN') ||
            upperHeaderCheck.includes('TAHUN/TINGKATAN') ||
            upperHeaderCheck.includes('NAMA GURU KELAS') ||
            upperHeaderCheck.includes('KESELURUHAN MURID');

          if (isStudentApdm) {
            // Automatically switch importMode to 'apdm_student'
            setImportMode('apdm_student');
            setApdmFileName(file.name);
            setApdmError(null);
            setApdmCommitSuccess(null);
            setApdmCommitError(null);

            // Convert buffer to base64 for preview
            const bytes = new Uint8Array(buffer);
            let binary = '';
            for (let i = 0; i < bytes.byteLength; i++) {
              binary += String.fromCharCode(bytes[i]);
            }
            const base64 = btoa(binary);
            setApdmFileBase64(base64);

            // Clear Guru state so it is clean
            setGuruFileName('');
            setGuruCsvData('');
            setGuruPreviewResponse(null);
            setGuruImportError(null);

            // Trigger APDM Preview automatically
            executeApdmPreviewWithData(base64, file.name);
            return;
          }

          setGuruCsvData(csvText);
        } catch (err: any) {
          console.error('Error reading Excel file:', err);
          setGuruImportError(`Ralat membaca fail Excel: ${err.message}`);
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = (event) => {
        const text = event.target?.result as string;
        const upperHeaderCheck = (text.slice(0, 5000) + ' ' + file.name).toUpperCase();
        const isStudentApdm = 
          upperHeaderCheck.includes('ID MURID') ||
          upperHeaderCheck.includes('PENJAGA 1') ||
          upperHeaderCheck.includes('TAHUN / TINGKATAN') ||
          upperHeaderCheck.includes('TAHUN/TINGKATAN') ||
          upperHeaderCheck.includes('NAMA GURU KELAS') ||
          upperHeaderCheck.includes('KESELURUHAN MURID');

        if (isStudentApdm) {
          setImportMode('apdm_student');
          setApdmFileName(file.name);
          setApdmError(null);
          setApdmCommitSuccess(null);
          setApdmCommitError(null);

          const base64 = btoa(unescape(encodeURIComponent(text)));
          setApdmFileBase64(base64);

          setGuruFileName('');
          setGuruCsvData('');
          setGuruPreviewResponse(null);
          setGuruImportError(null);

          executeApdmPreviewWithData(base64, file.name);
          return;
        }

        setGuruCsvData(text);
      };
      reader.readAsText(file);
    }
  };

  const handleOpenGuruCommitModal = () => {
    if (!guruPreviewResponse || !guruPreviewResponse.sessionId) {
      setGuruCommitError({
        title: 'Tiada Sesi Pra-tonton',
        message: 'Sila jana pra-tonton lembaran kerja guru terlebih dahulu sebelum mengkomit data.',
      });
      return;
    }
    setGuruCommitError(null);
    setGuruCommitConfirmedCheckbox(false);
    setShowGuruCommitModal(true);
  };

  const handleExecuteGuruCommit = async () => {
    if (!guruPreviewResponse || !guruPreviewResponse.sessionId) return;
    if (!guruCommitConfirmedCheckbox) return;

    setIsCommittingGuru(true);
    setGuruCommitError(null);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/import/guru-commit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken || ''}`,
        },
        body: JSON.stringify({
          sessionId: guruPreviewResponse.sessionId,
        }),
      });

      const data = await parseResponseSafely(res, 'Ralat semasa mengkomit data guru.');

      setShowGuruCommitModal(false);
      const successInfo = {
        committedCount: data.committedCount,
        sessionId: data.sessionId,
        target: data.target || 'gen-lang-client-0384285333/ai-studio-9da55e18-8b12-4090-9356-16a74f3c27e2',
      };
      setGuruCommitResult({ committedCount: data.committedCount, sessionId: data.sessionId });
      setGuruCommitSuccess(successInfo);

      await fetchPersonnel();
      await fetchImportSessions();
      await fetchAuditTrail();
    } catch (err: any) {
      console.warn('Guru commit notice:', err);
      setGuruCommitError({
        title: 'Gagal Mengkomit Data Guru',
        message: err.message || 'Ralat rangkaian atau pangkalan data tidak dapat diakses. Tiada data ditulis.',
      });
    } finally {
      setIsCommittingGuru(false);
    }
  };

  const handleGuruReset = () => {
    setGuruSheetUrl('');
    setGuruCsvData('');
    setGuruFileName('');
    setGuruPreviewResponse(null);
    setGuruImportError(null);
    setGuruCommitResult(null);
    setGuruCommitSuccess(null);
    setGuruCommitError(null);
    setShowGuruCommitModal(false);
    setGuruCommitConfirmedCheckbox(false);
  };

  // ==========================================
  // MODULE 8C: APDM Student Excel (.xlsx) Import & 6YO Gate
  // (State hoisted to top of component for auto-detection support)

  const handleApdmFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setApdmFileName(file.name);
    setApdmError(null);
    setApdmCommitSuccess(null);
    setApdmCommitError(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const buffer = event.target?.result as ArrayBuffer;
        const bytes = new Uint8Array(buffer);
        let binary = '';
        const len = bytes.byteLength;
        for (let i = 0; i < len; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        const base64 = btoa(binary);
        setApdmFileBase64(base64);
      } catch (err: any) {
        console.error('Error reading APDM Excel file:', err);
        setApdmError(`Ralat membaca fail APDM: ${err.message}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleApdmPreview = async () => {
    await executeApdmPreviewWithData(apdmFileBase64, apdmFileName);
  };

  const handleToggleSixYearOld = (rowId: string) => {
    setSixYearOldPromotionMap(prev => ({
      ...prev,
      [rowId]: !prev[rowId],
    }));
  };

  const handleSelectAllSixYearOld = (promote: boolean) => {
    if (!apdmPreviewResponse?.sixYearsOldStudents) return;
    const nextMap: Record<string, boolean> = {};
    apdmPreviewResponse.sixYearsOldStudents.forEach((st: any) => {
      nextMap[st.rowId] = promote;
    });
    setSixYearOldPromotionMap(nextMap);
  };

  const handleOpenApdmCommitModal = () => {
    if (!apdmPreviewResponse || !apdmPreviewResponse.sessionId) {
      setApdmCommitError({
        title: 'Tiada Sesi Pra-tonton',
        message: 'Sila muat naik fail APDM dan jana pra-tonton terlebih dahulu.',
      });
      return;
    }
    setApdmCommitError(null);
    setApdmCommitConfirmedCheckbox(false);
    setShowApdmCommitModal(true);
  };

  const handleExecuteApdmCommit = async () => {
    if (!apdmPreviewResponse || !apdmPreviewResponse.sessionId) return;
    if (!apdmCommitConfirmedCheckbox) return;

    setIsCommittingApdm(true);
    setApdmCommitError(null);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const promotedIds = Object.keys(sixYearOldPromotionMap).filter(k => sixYearOldPromotionMap[k]);

      const res = await fetch('/api/import/apdm-student-commit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken || ''}`,
        },
        body: JSON.stringify({
          sessionId: apdmPreviewResponse.sessionId,
          sixYearsOldPromoteIds: promotedIds,
        }),
      });

      const data = await parseResponseSafely(res, 'Ralat semasa mengkomit data murid ke SSOT.');

      setShowApdmCommitModal(false);
      setApdmCommitSuccess({
        sessionId: data.sessionId,
        committedCount: data.committedCount,
        target: data.target || 'gen-lang-client-0384285333/ai-studio-9da55e18-8b12-4090-9356-16a74f3c27e2',
      });

      if (selectedAcademicYear) {
        await fetchEnrollments(selectedAcademicYear);
      }
      await fetchImportSessions();
      await fetchAuditTrail();
    } catch (err: any) {
      console.warn('APDM commit notice:', err);
      setApdmCommitError({
        title: 'Gagal Mengkomit Data Murid APDM',
        message: err.message || 'Ralat rangkaian atau pangkalan data tidak dapat diakses. Tiada data ditulis.',
      });
    } finally {
      setIsCommittingApdm(false);
    }
  };

  const handleApdmReset = () => {
    setApdmFileName('');
    setApdmFileBase64('');
    setApdmPreviewResponse(null);
    setApdmError(null);
    setSixYearOldPromotionMap({});
    setApdmCommitSuccess(null);
    setApdmCommitError(null);
    setShowApdmCommitModal(false);
    setApdmCommitConfirmedCheckbox(false);
  };

  // ==========================================
  // MODULE 8B: Incremental Import (IDS)
  // ==========================================
  const [importType, setImportType] = useState<'personnel' | 'student'>('student');
  const [pasteData, setPasteData] = useState('');
  const [idsPreview, setIdsPreview] = useState<any[]>([]);
  const [idsSummary, setIdsSummary] = useState({ insert: 0, fill: 0, conflict: 0, skip: 0 });
  const [importActive, setImportActive] = useState(false);

  const handleIdsPreview = async () => {
    if (!pasteData.trim()) {
      alert('Sila tampal data terlebih dahulu.');
      return;
    }
    setLoading(true);
    const lines = pasteData.split('\n').map(l => l.trim()).filter(Boolean);
    const resolvedRows: any[] = [];
    let insertCount = 0;
    let fillCount = 0;
    let conflictCount = 0;
    let skipCount = 0;

    try {
      for (const line of lines) {
        const cols = line.split(/[,\t]/).map(c => c.trim());
        if (cols.length < 2) continue;

        if (importType === 'personnel') {
          // Columns: Name, IC, Gender, Email, Phone, EmploymentStatus, TeachingStatus
          const [name, ic, genderRaw, email, phone, empStatus, teachStatus] = cols;
          const gender = (genderRaw?.toUpperCase().startsWith('P') ? 'P' : 'L') as 'L' | 'P';
          const cleanIc = ic?.replace(/[^a-zA-Z0-9]/g, '') || '';

          if (!cleanIc) continue;
          const scopedKey = scopedDocId(activeSchoolCode, cleanIc);

          // Check DB
          const ref = doc(db, 'personnel', scopedKey);
          const snap = await getDoc(ref);

          if (!snap.exists()) {
            insertCount++;
            resolvedRows.push({
              key: scopedKey,
              type: 'personnel',
              status: 'INSERT',
              action: 'Kemasukan Baharu',
              data: {
                id: scopedKey,
                schoolCode: activeSchoolCode,
                name: name || 'GURU BARU',
                ic: ic,
                gender,
                email: email || '',
                phone: phone || '',
                employmentStatus: empStatus || 'Tetap',
                teachingStatus: teachStatus || 'Aktif',
                portfolios: [], committees: [], coordinators: [], additionalResponsibilities: []
              },
              details: 'Rekod tidak ditemui dalam SSOT. Profil akan didaftarkan.'
            });
          } else {
            const existing = snap.data() as PersonnelProfile;
            const diffs: string[] = [];
            const emptyFills: Partial<PersonnelProfile> = {};

            // Compare Name
            if (name && existing.name !== name) {
              diffs.push(`Nama: "${existing.name}" -> "${name}"`);
            }
            // Compare Email
            if (email && existing.email !== email) {
              if (!existing.email) emptyFills.email = email;
              else diffs.push(`E-mel: "${existing.email}" -> "${email}"`);
            }
            // Compare Phone
            if (phone && existing.phone !== phone) {
              if (!existing.phone) emptyFills.phone = phone;
              else diffs.push(`Telefon: "${existing.phone}" -> "${phone}"`);
            }

            if (diffs.length > 0) {
              conflictCount++;
              resolvedRows.push({
                key: cleanIc,
                type: 'personnel',
                status: 'CONFLICT',
                action: 'Konflik Nilai',
                data: { ...existing },
                details: `Terdapat perbezaan nilai dalam pangkalan data: ${diffs.join(', ')}. Rekod ini dilangkau untuk keselamatan.`
              });
            } else if (Object.keys(emptyFills).length > 0) {
              fillCount++;
              resolvedRows.push({
                key: cleanIc,
                type: 'personnel',
                status: 'FILL_EMPTY',
                action: 'Isi Medan Kosong',
                data: { ...existing, ...emptyFills },
                details: `Medan kosong akan diisi: ${Object.keys(emptyFills).join(', ')}.`
              });
            } else {
              skipCount++;
              resolvedRows.push({
                key: cleanIc,
                type: 'personnel',
                status: 'SKIP',
                action: 'Bertindih (Langkau)',
                data: existing,
                details: 'Maklumat sepadan sepenuhnya dengan rekod semasa.'
              });
            }
          }

        } else {
          // Columns: StudentID, Name, Gender, Race, Phone, Email
          const [sId, name, genderRaw, race, phone, email] = cols;
          const gender = (genderRaw?.toUpperCase().startsWith('P') ? 'P' : 'L') as 'L' | 'P';
          const cleanId = sId?.toUpperCase().trim() || '';

          if (!cleanId) continue;
          const scopedId = scopedDocId(activeSchoolCode, cleanId);

          // Check DB
          const ref = doc(db, 'student_master', scopedId);
          const snap = await getDoc(ref);

          if (!snap.exists()) {
            insertCount++;
            resolvedRows.push({
              key: scopedId,
              type: 'student',
              status: 'INSERT',
              action: 'Kemasukan Baharu',
              data: {
                student_id: scopedId,
                schoolCode: activeSchoolCode,
                name: name || 'MURID BARU',
                gender,
                race: race || 'Melayu',
                phone: phone || '',
                email: email || ''
              },
              details: 'Murid baru dikesan. Profil master akan diwujudkan.'
            });
          } else {
            const existing = snap.data() as StudentMaster;
            const diffs: string[] = [];
            const emptyFills: Partial<StudentMaster> = {};

            if (name && existing.name !== name) {
              diffs.push(`Nama: "${existing.name}" -> "${name}"`);
            }
            if (race && existing.race !== race) {
              if (!existing.race) emptyFills.race = race;
              else diffs.push(`Kaum: "${existing.race}" -> "${race}"`);
            }

            if (diffs.length > 0) {
              conflictCount++;
              resolvedRows.push({
                key: cleanId,
                type: 'student',
                status: 'CONFLICT',
                action: 'Konflik Nilai',
                data: existing,
                details: `Terdapat perbezaan nilai: ${diffs.join(', ')}. Rekod dilangkau.`
              });
            } else if (Object.keys(emptyFills).length > 0) {
              fillCount++;
              resolvedRows.push({
                key: cleanId,
                type: 'student',
                status: 'FILL_EMPTY',
                action: 'Isi Medan Kosong',
                data: { ...existing, ...emptyFills },
                details: `Mengisi medan kosong: ${Object.keys(emptyFills).join(', ')}.`
              });
            } else {
              skipCount++;
              resolvedRows.push({
                key: cleanId,
                type: 'student',
                status: 'SKIP',
                action: 'Bertindih (Langkau)',
                data: existing,
                details: 'Maklumat sedia ada adalah sepadan sepenuhnya.'
              });
            }
          }
        }
      }

      setIdsPreview(resolvedRows);
      setIdsSummary({ insert: insertCount, fill: fillCount, conflict: conflictCount, skip: skipCount });
    } catch (e) {
      console.error(e);
      alert('Ralat memproses pratonton IDS.');
    }
    setLoading(false);
  };

  const commitIdsImport = async () => {
    if (idsPreview.length === 0) return;
    setLoading(true);
    let successCount = 0;
    const sessionId = `session_${Date.now()}`;

    try {
      for (const row of idsPreview) {
        if (row.status === 'INSERT' || row.status === 'FILL_EMPTY') {
          const colName = row.type === 'personnel' ? 'personnel' : 'student_master';
          const ref = doc(db, colName, row.key);
          const snap = await getDoc(ref);

          // Prepare rollback history record
          const rollbackId = `rollback_${Date.now()}_${row.key}`;
          const rollbackRef = doc(db, 'rollback_records', rollbackId);
          await setDoc(rollbackRef, {
            id: rollbackId,
            schoolCode: activeSchoolCode,
            sessionId,
            collection: colName,
            docId: row.key,
            actionType: row.status,
            previousState: snap.exists() ? snap.data() : null
          });

          // Perform write
          if (row.type === 'personnel') {
            await setDoc(ref, { ...row.data, schoolCode: activeSchoolCode }, { merge: true });

            // Backward compatible collection update
            await setDoc(doc(db, 'teachers', row.key), {
              schoolCode: activeSchoolCode,
              name: row.data.name,
              ic: row.data.ic,
              email: row.data.email?.toLowerCase().trim()
            }, { merge: true });

            // Automatically mirror into users collection for Staff Attendance Accounts
            try {
              const cleanEmail = row.data.email?.toLowerCase().trim() || '';
              const posUpper = String(row.data.position || row.data.jawatan || '').toUpperCase();
              const isGb = posUpper.includes('GURU BESAR') || posUpper === 'GB' || row.data.leadershipRole === 'GURU_BESAR';
              const catUpper = String(row.data.category || '').toUpperCase();
              const isAkp = catUpper === 'AKP' || posUpper.includes('PKA') || posUpper.includes('PPM') || posUpper.includes('PT') || posUpper.includes('PEMBANTU') || posUpper.includes('KERANI') || posUpper.includes('OPERASI');
              const cleanIc = String(row.data.ic || '').replace(/[^0-9]/g, '');
              const userDocId = scopedDocId(activeSchoolCode, cleanIc ? `staff_${cleanIc}` : `staff_${row.key}`);

              await setDoc(doc(db, 'users', userDocId), {
                uid: userDocId,
                schoolCode: activeSchoolCode,
                name: row.data.name,
                email: cleanEmail,
                category: isGb ? 'PRINCIPAL' : (isAkp ? 'AKP' : 'GURU'),
                role: isGb ? 'PRINCIPAL' : (isAkp ? 'AKP' : 'GURU'),
                ic: row.data.ic || '',
                phone: row.data.phone || '',
                grade: row.data.grade || '',
                position: row.data.position || '',
                staffFileNo: row.data.staffFileNo || '',
                personnelId: row.key,
                active: true,
                isPreRegistered: true,
                updatedAt: new Date().toISOString(),
              }, { merge: true });
            } catch (userMirrorErr) {
              console.warn('Note: Master Data user mirror notice:', userMirrorErr);
            }

          } else {
            await setDoc(ref, { ...row.data, schoolCode: activeSchoolCode }, { merge: true });
          }
          successCount++;
        }
      }

      // Record Import Session metadata
      const sessionDoc: ImportSession = {
        id: sessionId,
        schoolCode: activeSchoolCode,
        timestamp: new Date().toISOString(),
        importType: importType,
        summary: idsSummary,
        status: 'active',
        actorName: auth.currentUser?.displayName || auth.currentUser?.email || 'Pentadbir Utama'
      };
      await setDoc(doc(db, 'import_sessions', sessionId), sessionDoc);

      await logAuditTrail(
        'IMPORT', 
        6, 
        sessionId, 
        `Melaksanakan import pintar IDS (${importType}) dengan ID Sesi ${sessionId}. Kemasukan: ${idsSummary.insert}, Isi medan kosong: ${idsSummary.fill}`
      );

      alert(`Import IDS Berjaya! ${successCount} rekod telah dikemas kini atau dimasukkan.`);
      setPasteData('');
      setIdsPreview([]);
      setIdsSummary({ insert: 0, fill: 0, conflict: 0, skip: 0 });
      await fetchPersonnel();
      await fetchEnrollments(selectedAcademicYear);
      await fetchImportSessions();
    } catch (e) {
      console.error(e);
      alert('Ralat komit import data.');
    }
    setLoading(false);
  };

  const rollbackImportSession = async (sessId: string) => {
    if (!confirm('Adakah anda pasti mahu membatalkan (rollback) sesi import ini? Semua rekod yang dimasukkan akan dipadamkan, dan rekod yang dikemas kini akan dikembalikan kepada nilai asal.')) return;
    
    setLoading(true);
    try {
      // Fetch all rollback records for this session
      const q = query(collection(db, 'rollback_records'), where('sessionId', '==', sessId));
      const snap = await getDocs(q);
      const records = snap.docs.map(d => d.data() as RollbackRecord);

      let revertedCount = 0;

      for (const rec of records) {
        if (rec.actionType === 'INSERT') {
          // If it was inserted, delete it!
          await deleteDoc(doc(db, rec.collection, rec.docId));
          if (rec.collection === 'personnel') {
            await deleteDoc(doc(db, 'teachers', rec.docId));
          }
        } else {
          // If it was updated/filled, restore previous state!
          if (rec.previousState) {
            await setDoc(doc(db, rec.collection, rec.docId), rec.previousState);
            if (rec.collection === 'personnel') {
              await setDoc(doc(db, 'teachers', rec.docId), {
                name: rec.previousState.name,
                ic: rec.previousState.ic,
                email: rec.previousState.email?.toLowerCase().trim()
              }, { merge: true });
            }
          }
        }
        revertedCount++;
      }

      // Update Import Session status
      await updateDoc(doc(db, 'import_sessions', sessId), { status: 'rolled_back' });

      // Log to audit trail
      await logAuditTrail(
        'ROLLBACK', 
        6, 
        sessId, 
        `Membatalkan (rollback) sesi import ${sessId}. ${revertedCount} rekod telah dikembalikan ke keadaan asal.`
      );

      alert(`Pengunduran berjaya! ${revertedCount} rekod dikembalikan.`);
      await fetchImportSessions();
      await fetchPersonnel();
      await fetchEnrollments(selectedAcademicYear);
    } catch (e) {
      console.error('Failed to rollback import:', e);
      alert('Gagal melakukan pengunduran sesi import.');
    }
    setLoading(false);
  };

  return (
    <div className="bg-slate-50 min-h-screen text-slate-900 rounded-3xl overflow-hidden border border-slate-200">
      {/* Tab Navigation Header */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-40 px-8 py-4">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <ShieldCheck className="text-blue-600" size={28} />
              <h2 className="text-2xl font-black italic uppercase tracking-tighter text-slate-900">
                Pangkalan Data Induk (SSOT)
              </h2>
            </div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mt-1">
              Satu punca kebenaran (Single Source of Truth) iSEF Governance & Metadata System
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <span className="text-xs font-black text-slate-500 uppercase">Sesi Aktif / Perancangan:</span>
            <select
              value={selectedAcademicYear}
              onChange={(e) => {
                if (e.target.value === '__ADD_NEW__') {
                  setShowQuickYearCreator(true);
                  return;
                }
                setSelectedAcademicYear(e.target.value);
              }}
              className="bg-slate-900 text-amber-300 border border-slate-700 rounded-xl px-4 py-2 text-xs font-black transition-colors cursor-pointer"
            >
              {Array.from(
                new Set(['2026', '2027', '2028', ...academicYears.map((y) => y.year)])
              )
                .filter(Boolean)
                .sort((a, b) => a.localeCompare(b))
                .map((yr) => {
                  const found = academicYears.find((y) => y.year === yr);
                  const isCurr = yr === '2026' || found?.status === 'active';
                  return (
                    <option key={yr} value={yr}>
                      Sesi {yr} {isCurr ? '● (Semasa)' : '(Perancangan)'}
                    </option>
                  );
                })}
              <option value="__ADD_NEW__">+ Sesi Baharu...</option>
            </select>

            {selectedAcademicYear === '2026' || selectedAcademicYear.startsWith('2026') ? (
              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-black">
                🟢 Sesi Semasa ({selectedAcademicYear})
              </span>
            ) : (
              <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-black">
                🟡 Mod Perancangan Sesi Baharu ({selectedAcademicYear}) — Data Sesi 2026 Kekal Selamat
              </span>
            )}

            {showQuickYearCreator && (
              <div className="flex items-center gap-1.5 bg-slate-100 border border-slate-300 rounded-xl p-1.5">
                <input
                  type="text"
                  value={quickYearInput}
                  onChange={(e) => setQuickYearInput(e.target.value)}
                  placeholder="cth: 2029"
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold w-24"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await handleQuickAddAndSelectAcademicYear(quickYearInput);
                    setQuickYearInput('');
                    setShowQuickYearCreator(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-black cursor-pointer"
                >
                  Pilih
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickYearCreator(false)}
                  className="text-slate-500 hover:text-slate-800 text-xs font-bold px-1"
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Horizontal Navigation Sub-Tabs (Legacy mode only) */}
        {!modularMode && (
          <div className="flex flex-wrap gap-2 mt-6 border-t border-slate-100 pt-4">
            <SubTabBtn active={activeSubTab === 'config'} onClick={() => setActiveSubTab('config')} icon={<Settings size={16} />} label="Profil Sekolah" />
            <SubTabBtn active={activeSubTab === 'academic_years'} onClick={() => setActiveSubTab('academic_years')} icon={<Calendar size={16} />} label="Sesi Akademik" />
            <SubTabBtn active={activeSubTab === 'personnel'} onClick={() => setActiveSubTab('personnel')} icon={<UserSquare size={16} />} label="Profil Guru & Portfolio" />
            <SubTabBtn active={activeSubTab === 'mysg_jawatankuasa'} onClick={() => setActiveSubTab('mysg_jawatankuasa')} icon={<Layers size={16} />} label="Jawatankuasa & Beban MySG" />
            <SubTabBtn active={activeSubTab === 'carta_organisasi'} onClick={() => setActiveSubTab('carta_organisasi')} icon={<Network size={16} />} label="Carta Organisasi" />
            <SubTabBtn active={activeSubTab === 'classes'} onClick={() => setActiveSubTab('classes')} icon={<Building2 size={16} />} label="Kelas & Guru Kelas" />
            <SubTabBtn active={activeSubTab === 'subject_allocations'} onClick={() => setActiveSubTab('subject_allocations')} icon={<BookOpen size={16} />} label="Agihan Mengajar (Jadual)" />
            <SubTabBtn active={activeSubTab === 'students'} onClick={() => setActiveSubTab('students')} icon={<Users2 size={16} />} label="Profil Murid & Promosi" />
            <SubTabBtn active={activeSubTab === 'import'} onClick={() => setActiveSubTab('import')} icon={<UploadCloud size={16} />} label="Import Pintar (IDS)" />
            <SubTabBtn active={activeSubTab === 'history'} onClick={() => setActiveSubTab('history')} icon={<FolderOpen size={16} />} label="Sejarah Import & Rollback" />
            <SubTabBtn active={activeSubTab === 'audit'} onClick={() => setActiveSubTab('audit')} icon={<ShieldCheck size={16} />} label="Log Audit SSOT" />
          </div>
        )}
      </div>

      <div className="p-6 sm:p-8 space-y-6">
        {modularMode && onBackToMainDashboard && (
          <ModuleBreadcrumbBar
            lightSurface
            parentLabel={showSubHub ? parentModuleLabel : 'Master Data'}
            currentLabel={
              showSubHub
                ? 'Pusat Master Data (SSOT)'
                : ({
                    config: 'Profil Sekolah',
                    academic_years: 'Sesi Akademik',
                    personnel: 'Profil Guru & Portfolio',
                    mysg_jawatankuasa: 'Jawatankuasa & Beban MySG',
                    carta_organisasi: 'Carta Organisasi',
                    classes: 'Kelas & Guru Kelas',
                    subject_allocations: 'Agihan Mengajar (Jadual)',
                    students: 'Profil Murid & Promosi',
                    import: 'Import Pintar (IDS)',
                    history: 'Sejarah Import & Rollback',
                    audit: 'Log Audit SSOT',
                  }[activeSubTab] || 'Master Data')
            }
            onBackToHome={onBackToMainDashboard}
            onBackToParent={showSubHub ? onBackToParentModule : () => setShowSubHub(true)}
          />
        )}

        {modularMode && showSubHub ? (
          <div className="space-y-8">
            {[
              {
                heading: '1. Identiti & Sesi Sekolah',
                subtitle: 'Konfigurasi asas profil sekolah, pas pelawat & tahun persekolahan.',
                cards: [
                  {
                    id: 'config' as MDSubTab,
                    title: 'Profil & Identiti Sekolah',
                    description: 'Tetapan nama, kod sekolah, slogan, logo, pentadbir & Pas Pelawat.',
                    icon: Settings,
                    iconBoxClass: 'bg-blue-50 border-blue-200 text-blue-600',
                    accentTextClass: 'text-blue-600',
                    kickerText: activeSchoolCode,
                  },
                  {
                    id: 'academic_years' as MDSubTab,
                    title: 'Sesi Akademik Sekolah',
                    description: 'Pengurusan tahun aktif, sesi sejarah dan mod perancangan tahun baharu.',
                    icon: Calendar,
                    iconBoxClass: 'bg-amber-50 border-amber-200 text-amber-600',
                    accentTextClass: 'text-amber-600',
                    kickerText: `Sesi ${selectedAcademicYear}`,
                  },
                ],
              },
              {
                heading: '2. Personel, Jawatankuasa MySG & Carta',
                subtitle: 'Pengurusan tenaga pengajar, AKP, beban tugas MySG & organisasi rasmi.',
                cards: [
                  {
                    id: 'personnel' as MDSubTab,
                    title: 'Profil Guru & Portfolio',
                    description: 'Senarai staf Guru & AKP, jawatan hakiki, e-mel serta portfolio sekolah.',
                    icon: UserSquare,
                    iconBoxClass: 'bg-emerald-50 border-emerald-200 text-emerald-600',
                    accentTextClass: 'text-emerald-600',
                    kickerText: `${personnel.length} Staf`,
                  },
                  {
                    id: 'mysg_jawatankuasa' as MDSubTab,
                    title: 'Jawatankuasa & Beban MySG',
                    description: 'Penyelarasan 79 jawatankuasa MySG, Ketua Panitia dan agihan beban guru.',
                    icon: Layers,
                    iconBoxClass: 'bg-indigo-50 border-indigo-200 text-indigo-600',
                    accentTextClass: 'text-indigo-600',
                    kickerText: `${mysgItems.length} Portfolio`,
                  },
                  {
                    id: 'carta_organisasi' as MDSubTab,
                    title: 'Carta Organisasi Sekolah',
                    description: 'Semakan terus 5 carta organisasi rasmi segerak bersama data MySG.',
                    icon: Network,
                    iconBoxClass: 'bg-sky-50 border-sky-200 text-sky-600',
                    accentTextClass: 'text-sky-600',
                    kickerText: '5 Carta',
                  },
                ],
              },
              {
                heading: '3. Kelas, Agihan Mengajar & Murid',
                subtitle: 'Struktur kelas Tahun 1–6 & Prasekolah, agihan waktu jadual dan data murid.',
                cards: [
                  {
                    id: 'classes' as MDSubTab,
                    title: 'Kelas & Guru Kelas',
                    description: 'Penetapan senarai kelas aktif serta lantikan Guru Kelas mengikut sesi.',
                    icon: Building2,
                    iconBoxClass: 'bg-cyan-50 border-cyan-200 text-cyan-600',
                    accentTextClass: 'text-cyan-600',
                    kickerText: `${classes.length} Kelas`,
                  },
                  {
                    id: 'subject_allocations' as MDSubTab,
                    title: 'Agihan Mengajar (Jadual)',
                    description: 'Pemetaan guru mata pelajaran dan bilangan waktu mengajar mingguan.',
                    icon: BookOpen,
                    iconBoxClass: 'bg-blue-50 border-blue-200 text-blue-600',
                    accentTextClass: 'text-blue-600',
                    kickerText: `${allocations.length} Agihan`,
                  },
                  {
                    id: 'students' as MDSubTab,
                    title: 'Profil Murid & Promosi',
                    description: 'Senarai murid aktif APDM, kemaskini kelas dan promosi tahunan murid.',
                    icon: Users2,
                    iconBoxClass: 'bg-purple-50 border-purple-200 text-purple-600',
                    accentTextClass: 'text-purple-600',
                    kickerText: `${activeEnrollments.length} Murid`,
                  },
                ],
              },
              {
                heading: '4. Import Pintar, Sejarah & Audit',
                subtitle: 'Import berpusat Google Sheets / APDM serta jejak keselamatan rekod.',
                cards: [
                  {
                    id: 'import' as MDSubTab,
                    title: 'Import Pintar (IDS)',
                    description: 'Muat naik Google Sheets guru dan fail Excel/CSV APDM murid secara automatik.',
                    icon: UploadCloud,
                    iconBoxClass: 'bg-teal-50 border-teal-200 text-teal-600',
                    accentTextClass: 'text-teal-600',
                    kickerText: 'Sheets / XLSX',
                  },
                  {
                    id: 'history' as MDSubTab,
                    title: 'Sejarah Import & Rollback',
                    description: 'Semak sesi import terdahulu dan kembalikan rekod asal jika perlu.',
                    icon: FolderOpen,
                    iconBoxClass: 'bg-amber-50 border-amber-200 text-amber-600',
                    accentTextClass: 'text-amber-600',
                    kickerText: `${importSessions.length} Sesi`,
                  },
                  {
                    id: 'audit' as MDSubTab,
                    title: 'Log Audit SSOT',
                    description: 'Pemantauan telus setiap perubahan konfigurasi, lantikan dan data induk.',
                    icon: ShieldCheck,
                    iconBoxClass: 'bg-slate-100 border-slate-200 text-slate-700',
                    accentTextClass: 'text-slate-700',
                    kickerText: `${auditTrail.length} Log`,
                  },
                ],
              },
            ].map((group) => (
              <div key={group.heading} className="space-y-3">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wide text-slate-800">
                    {group.heading}
                  </h3>
                  <p className="text-xs text-slate-500">{group.subtitle}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {group.cards.map((card) => (
                    <ModularCard
                      key={card.id}
                      lightSurface
                      title={card.title}
                      description={card.description}
                      icon={card.icon}
                      iconBoxClass={card.iconBoxClass}
                      accentTextClass={card.accentTextClass}
                      kickerText={card.kickerText}
                      onClick={() => {
                        setActiveSubTab(card.id);
                        setShowSubHub(false);
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
        <>
        {loading && (
          <div className="flex items-center justify-center py-20 bg-white rounded-3xl border border-slate-100 shadow-sm mb-6">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
            <span className="ml-3 text-xs font-bold uppercase tracking-wider text-slate-400">Memuatkan data...</span>
          </div>
        )}

        {!loading && (
          <div className="space-y-8">
            {/* ======================================================== */}
            {/* SUB-TAB 1: PROFIL & IDENTITI SEKOLAH (MULTI-TENANT) */}
            {/* ======================================================== */}
            {activeSubTab === 'config' && schoolConfig && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                        Profil &amp; Identiti Sekolah
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 font-mono text-xs font-black">
                        {activeSchoolCode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Ubah nama sekolah, lencana/logo, slogan dan senarai e-mel pentadbir yang dipaparkan di Navbar, Footer dan semua laporan.
                    </p>
                  </div>
                  {!editingConfig ? (
                    <div className="flex flex-wrap items-center gap-2 self-start">
                      {isGuruBesarOrAdmin && (
                        <button
                          type="button"
                          onClick={() => setShowVisitorPassModal(true)}
                          className="flex items-center gap-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl transition-all cursor-pointer"
                          title="Buka panel pengurusan Pas Pelawat Sementara pegawai pemantau (PPD / JPN / Nazir)"
                        >
                          <Key size={14} /> Pas Pelawat
                        </button>
                      )}
                      <button
                        onClick={() => setEditingConfig(true)}
                        className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl transition-all cursor-pointer"
                      >
                        <Edit3 size={14} /> Kemas Kini Profil
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2 self-start">
                      <button
                        onClick={saveSchoolConfig}
                        className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl transition-all cursor-pointer"
                      >
                        <Save size={14} /> Simpan Perubahan
                      </button>
                      <button
                        onClick={() => {
                          setConfigForm(schoolConfig);
                          setEditingConfig(false);
                        }}
                        className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl transition-all cursor-pointer"
                      >
                        <X size={14} /> Batal
                      </button>
                    </div>
                  )}
                </div>

                {profileSaveMsg && (
                  <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-3 text-emerald-800 text-xs font-bold">
                    <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                    <span>{profileSaveMsg}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-6">
                    <div>
                      <label className="block text-xs font-black uppercase text-slate-400 mb-2">Nama Sekolah *</label>
                      <input
                        type="text"
                        disabled={!editingConfig}
                        value={configForm.schoolName || ''}
                        onChange={(e) => setConfigForm({ ...configForm, schoolName: e.target.value })}
                        className="w-full bg-slate-50 disabled:bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-black uppercase text-slate-400 mb-2">Slogan / Subtajuk Sekolah</label>
                      <input
                        type="text"
                        disabled={!editingConfig}
                        value={configForm.slogan ?? DEFAULT_SCHOOL_SLOGAN}
                        placeholder={DEFAULT_SCHOOL_SLOGAN}
                        onChange={(e) => setConfigForm({ ...configForm, slogan: e.target.value })}
                        className="w-full bg-slate-50 disabled:bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-black uppercase text-slate-400 mb-2">Jenis Sekolah</label>
                        <select
                          disabled={!editingConfig}
                          value={configForm.schoolType || 'SJKC'}
                          onChange={(e) => setConfigForm({ ...configForm, schoolType: e.target.value as any })}
                          className="w-full bg-slate-50 disabled:opacity-75 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                        >
                          <option value="SK">Sekolah Kebangsaan (SK)</option>
                          <option value="SJKC">Sekolah Jenis Kebangsaan Cina (SJKC)</option>
                          <option value="SJKT">Sekolah Jenis Kebangsaan Tamil (SJKT)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-black uppercase text-slate-400 mb-2">Kategori</label>
                        <select
                          disabled={!editingConfig}
                          value={configForm.schoolCategory || 'SKM'}
                          onChange={(e) => setConfigForm({ ...configForm, schoolCategory: e.target.value as any })}
                          className="w-full bg-slate-50 disabled:opacity-75 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                        >
                          <option value="SKM">Sekolah Kurang Murid (SKM)</option>
                          <option value="Non-SKM">Sekolah Biasa (Non-SKM)</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex gap-8 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!editingConfig}
                          checked={configForm.hasPreschool || false}
                          onChange={(e) => setConfigForm({ ...configForm, hasPreschool: e.target.checked })}
                          className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4"
                        />
                        <span className="text-xs font-black uppercase text-slate-600">Prasekolah</span>
                      </label>

                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!editingConfig}
                          checked={configForm.hasPPKI || false}
                          onChange={(e) => setConfigForm({ ...configForm, hasPPKI: e.target.checked })}
                          className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4"
                        />
                        <span className="text-xs font-black uppercase text-slate-600">Program Khas (PPKI)</span>
                      </label>
                    </div>
                  </div>

                  <div className="space-y-6">
                    <div>
                      <label className="block text-xs font-black uppercase text-slate-400 mb-2">Sesi Akademik Semasa</label>
                      <input
                        type="text"
                        disabled={!editingConfig}
                        value={configForm.academicSession || ''}
                        onChange={(e) => setConfigForm({ ...configForm, academicSession: e.target.value })}
                        className="w-full bg-slate-50 disabled:bg-slate-50/50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-800 focus:outline-none"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-black uppercase text-slate-400">Logo / Lencana Sekolah</label>
                        <button
                          type="button"
                          onClick={() => setIsLogoModalOpen(true)}
                          className="text-[11px] font-black uppercase tracking-wider text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-3 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <UploadCloud size={13} />
                          <span>Muat Naik / Ekstrak URL</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                        <div className="w-14 h-14 bg-slate-900 rounded-xl p-1 shrink-0 flex items-center justify-center">
                          <SchoolLogo src={configForm.schoolLogo || ''} schoolCode={activeSchoolCode} className="w-12 h-12" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <input
                            type="text"
                            disabled={!editingConfig}
                            value={configForm.schoolLogo || ''}
                            placeholder="Tampal URL logo atau klik Muat Naik"
                            onChange={(e) => setConfigForm({ ...configForm, schoolLogo: e.target.value })}
                            className="w-full bg-white disabled:bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-blue-500 truncate"
                          />
                          <p className="text-[10px] text-slate-400 mt-1">
                            {configForm.schoolLogo
                              ? (configForm.schoolLogo.startsWith('data:') ? 'Format: Imej Dimuat Naik (Tersimpan)' : 'Format: Pautan URL Luaran')
                              : 'Menggunakan lencana lalai kod sekolah'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-black uppercase text-slate-400 mb-2">
                        Senarai E-mel Admin / Guru Besar ({activeSchoolCode})
                      </label>
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {(configForm.adminEmails || []).map((em) => (
                          <span
                            key={em}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-mono font-bold"
                          >
                            {em}
                            {editingConfig && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfigForm({
                                    ...configForm,
                                    adminEmails: (configForm.adminEmails || []).filter((x) => x !== em),
                                  })
                                }
                                className="text-rose-500 hover:text-rose-700"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </span>
                        ))}
                        {(configForm.adminEmails || []).length === 0 && (
                          <span className="text-[11px] text-slate-400 italic">Belum ada e-mel admin tambahan ditetapkan.</span>
                        )}
                      </div>
                      {editingConfig && (
                        <div className="flex gap-2">
                          <input
                            type="email"
                            value={adminEmailInput}
                            onChange={(e) => setAdminEmailInput(e.target.value)}
                            placeholder="cth: gb@moe-dl.edu.my"
                            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const clean = adminEmailInput.trim().toLowerCase();
                              if (!clean || !clean.includes('@')) return;
                              const existing = configForm.adminEmails || [];
                              if (!existing.includes(clean)) {
                                setConfigForm({ ...configForm, adminEmails: [...existing, clean] });
                              }
                              setAdminEmailInput('');
                            }}
                            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase cursor-pointer"
                          >
                            Tambah Admin
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* ======================================================== */}
                {/* ☁️ PAUTAN GOOGLE DRIVE RASMI SEKOLAH (ARKIB SKAS) */}
                {/* ======================================================== */}
                <div className="mt-8 pt-6 border-t border-slate-200">
                  <div className="p-6 rounded-3xl bg-gradient-to-br from-emerald-50/90 via-teal-50/70 to-slate-50 border border-emerald-200/80 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider">
                            ARKIB CLOUD SEKOLAH
                          </span>
                          <h4 className="text-sm sm:text-base font-black uppercase tracking-tight text-slate-900">
                            ☁️ PAUTAN GOOGLE DRIVE RASMI SEKOLAH (ARKIB SKAS)
                          </h4>
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Semua bukti SKPM Kualiti@Sekolah (Poster OPR, Memo Panggilan, Minit Mesyuarat PKPA, Surat Lantikan &amp; Foto Aktiviti) disegerakkan secara automatik ke dalam Google Drive rasmi sekolah.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleTestSchoolDrive}
                        disabled={testingDrive}
                        className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black uppercase tracking-wide flex items-center gap-2 shrink-0 cursor-pointer shadow-sm transition-all"
                      >
                        <span>{testingDrive ? '⏳ Menguji Sambungan...' : '🧪 Uji Sambungan Drive Sekolah'}</span>
                      </button>
                    </div>

                    {driveTestResult && (
                      <div
                        className={`p-3.5 rounded-2xl border text-xs font-bold flex flex-wrap items-center justify-between gap-3 ${
                          driveTestResult.success
                            ? 'bg-emerald-100/80 border-emerald-300 text-emerald-950'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span>{driveTestResult.success ? '✅' : '⚠️'}</span>
                          <span>{driveTestResult.message}</span>
                        </div>
                        {(driveTestResult.folderUrl || driveTestResult.fileUrl) && (
                          <a
                            href={driveTestResult.folderUrl || driveTestResult.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5"
                          >
                            <span>📂 Buka di Google Drive Sekolah</span>
                          </a>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-black uppercase text-slate-600 mb-1.5">
                          URL Webhook Google Apps Script (Web App URL)
                        </label>
                        <input
                          type="text"
                          disabled={!editingConfig}
                          value={
                            configForm.schoolDriveWebhookUrl ?? DEFAULT_SCHOOL_DRIVE_WEBHOOK_URL
                          }
                          onChange={(e) =>
                            setConfigForm({
                              ...configForm,
                              schoolDriveWebhookUrl: e.target.value,
                            })
                          }
                          className="w-full bg-white disabled:bg-slate-100/80 border border-emerald-300/80 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-black uppercase text-slate-600 mb-1.5">
                          Token Keselamatan Drive (Secret Token)
                        </label>
                        <input
                          type="text"
                          disabled={!editingConfig}
                          value={
                            configForm.schoolDriveSecretToken ?? DEFAULT_SCHOOL_DRIVE_SECRET_TOKEN
                          }
                          onChange={(e) =>
                            setConfigForm({
                              ...configForm,
                              schoolDriveSecretToken: e.target.value,
                            })
                          }
                          className="w-full bg-white disabled:bg-slate-100/80 border border-emerald-300/80 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-emerald-600"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                      <div>
                        <label className="block text-[11px] font-black uppercase text-slate-600 mb-1.5">
                          Akaun E-mel Google Drive Rasmi Sekolah (Label Paparan)
                        </label>
                        <input
                          type="text"
                          disabled={!editingConfig}
                          value={
                            configForm.schoolDriveAccountEmail ?? DEFAULT_SCHOOL_DRIVE_ACCOUNT_EMAIL
                          }
                          onChange={(e) =>
                            setConfigForm({
                              ...configForm,
                              schoolDriveAccountEmail: e.target.value,
                            })
                          }
                          placeholder="cth: ycc3404@moe.edu.my"
                          className="w-full bg-white disabled:bg-slate-100/80 border border-emerald-300/80 rounded-xl px-3.5 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-emerald-600"
                        />
                      </div>
                      <div className="text-[11px] text-slate-600 leading-relaxed bg-white/80 p-3 rounded-xl border border-emerald-200/60">
                        <strong className="text-emerald-800">Status Pra-Konfigurasi:</strong> URL Webhook &amp; Token Keselamatan rasmi <code className="font-mono font-bold">{ DEFAULT_SCHOOL_DRIVE_SECRET_TOKEN }</code> telah diaktifkan secara lalai. Klik <strong>&ldquo;Kemas Kini Profil&rdquo;</strong> di atas jika ingin mengubah tetapan.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 2: ACADEMIC YEAR MANAGER */}
            {/* ======================================================== */}
            {activeSubTab === 'academic_years' && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md">
                <div className="mb-6">
                  <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                    Pengurusan Sesi Akademik
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Uruskan tahun sesi persekolahan. Rekod lama dikekalkan bagi pematuhan arkib sejarah.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  {/* Left Form */}
                  <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100">
                    <h4 className="text-xs font-black uppercase text-slate-600 mb-4 tracking-wider">Tambah Sesi Akademik</h4>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-black text-slate-400 mb-1">Sesi Akademik</label>
                        <input
                          type="text"
                          placeholder="Contoh: 2026/2027 atau 2027"
                          value={newYear}
                          onChange={(e) => setNewYear(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <button
                        onClick={addAcademicYear}
                        className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase py-2.5 rounded-xl transition-all"
                      >
                        <Plus size={14} /> Daftar Tahun
                      </button>
                    </div>
                  </div>

                  {/* Right List */}
                  <div className="lg:col-span-2">
                    <div className="overflow-x-auto rounded-2xl border border-slate-100">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider">
                            <th className="px-6 py-4">Sesi Akademik</th>
                            <th className="px-6 py-4">Status</th>
                            <th className="px-6 py-4 text-right">Tindakan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 italic">
                          {academicYears.map(y => (
                            <tr key={y.year} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-6 py-4 text-xs font-black text-slate-800">{y.year}</td>
                              <td className="px-6 py-4">
                                <span className={`text-[9px] font-black uppercase px-2.5 py-1 rounded-lg ${y.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                  {y.status === 'active' ? 'AKTIF (SESI UTAMA)' : 'SEJARAH'}
                                </span>
                              </td>
                              <td className="px-6 py-4 text-right">
                                {y.status !== 'active' && (
                                  <button
                                    onClick={() => setAcademicYearStatus(y.year, 'active')}
                                    className="text-xs font-black text-blue-600 hover:text-blue-800"
                                  >
                                    Set Sebagai Aktif
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 3: PERSONNEL MASTER & GOVERNANCE */}
            {/* ======================================================== */}
            {activeSubTab === 'personnel' && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                  <div>
                    <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                      Direktori & Profil Guru Pentadbir
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Satu profil induk mutlak untuk setiap tenaga pengajar (iSEPADU Core SSOT). Tiada rekod bertindih.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 self-start flex-wrap">
                    <button
                      type="button"
                      onClick={handleSyncPersonnelToUsers}
                      disabled={syncingPersonnelUsers}
                      className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl transition-all shadow-md cursor-pointer"
                      title="Selaraskan guru & AKP ke modul Kehadiran Staf agar guru dipaparkan dalam pemantauan kehadiran"
                    >
                      <RefreshCw size={14} className={syncingPersonnelUsers ? 'animate-spin' : ''} />
                      <span>{syncingPersonnelUsers ? 'Menyelaras...' : 'Selaras ke Kehadiran Staf'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openTeacherModal(null)}
                      className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl transition-all shadow-md cursor-pointer"
                    >
                      <Plus size={14} /> Daftar Guru Baharu
                    </button>
                  </div>
                </div>

                {syncPersonnelSuccess && (
                  <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-emerald-800 animate-in fade-in">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
                      <span className="text-xs font-bold">{syncPersonnelSuccess}</span>
                    </div>
                    <button onClick={() => setSyncPersonnelSuccess(null)} className="text-xs text-emerald-600 hover:text-emerald-900 font-bold ml-2">✕</button>
                  </div>
                )}

                {personnelError && (
                  <div className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-3 text-rose-700">
                    <AlertCircle size={20} className="shrink-0" />
                    <div>
                      <div className="text-xs font-black uppercase tracking-wider">Ralat Capaian SSOT</div>
                      <div className="text-xs font-bold mt-0.5">{personnelError}</div>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
                        <th className="px-6 py-4">Nama Guru</th>
                        <th className="px-6 py-4">No. KP / IC</th>
                        <th className="px-6 py-4">E-mel DELIMa</th>
                        <th className="px-6 py-4">Peranan (Jadual)</th>
                        <th className="px-6 py-4">Status Mengajar</th>
                        <th className="px-6 py-4">Tanggungjawab & Portfolio (Metadata)</th>
                        <th className="px-6 py-4 text-right">Tindakan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
                      {personnel.map((p, idx) => (
                        <tr key={`${p.id}_${idx}`} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-4 text-slate-900 uppercase">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{p.name}</span>
                              {Boolean((p as any).isGuruPemulihan) && (
                                <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                                  Guru Pemulihan (PBM/PMT)
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 italic mt-0.5">{p.employmentStatus} ({p.gender})</div>
                          </td>
                          <td className="px-6 py-4 font-mono text-slate-500">{p.ic}</td>
                          <td className="px-6 py-4 font-mono text-blue-600 font-normal">{p.email}</td>
                          <td className="px-6 py-4">
                            <StaffRoleCell
                              userId={p.id}
                              schoolCode={activeSchoolCode}
                              currentCategory={p.category || 'GURU'}
                              currentSubRole={(p as any).subRole || (p as any).primaryRoleCode || ((p as any).role === 'PRINCIPAL' || (p as any).jawatan === 'Guru Besar' ? 'GB' : undefined)}
                              currentRole={p.category || 'GURU'}
                              userEmail={p.email}
                              onUpdated={(newCat, newSub) => {
                                setPersonnel(prev => prev.map(item => item.id === p.id ? { ...item, category: newCat, subRole: newSub } : item));
                              }}
                              onRoleUpdated={(newRole) => {
                                setPersonnel(prev => prev.map(item => item.id === p.id ? { ...item, category: newRole } : item));
                              }}
                            />
                          </td>
                          <td className="px-6 py-4">
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-lg ${p.teachingStatus === 'Aktif' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                              {p.teachingStatus}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="space-y-1.5 max-w-sm">
                              {(() => {
                                const radarEntry = computeTeacherWorkloadRadar(mysgItems, personnel).find(
                                  (r) => r.teacherId === p.id || r.teacherName.toUpperCase() === String(p.name || '').toUpperCase()
                                );
                                const totalMata = radarEntry?.totalMata ?? Number((p as any).mataBebanMySG || 0);
                                const posCount = radarEntry?.positionCount ?? Number((p as any).mysgPositionCount || 0);
                                if (totalMata > 0 || posCount > 0) {
                                  const tone =
                                    totalMata > 12
                                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                                      : totalMata >= 10
                                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                      : 'bg-indigo-100 text-indigo-800 border-indigo-300';
                                  return (
                                    <div className={`inline-flex items-center gap-1.5 text-[9px] font-black uppercase px-2 py-0.5 rounded-md border ${tone}`}>
                                      <span>MySG: {totalMata} Mata</span>
                                      <span>· {posCount} Jawatan</span>
                                    </div>
                                  );
                                }
                                return null;
                              })()}
                              <div className="flex flex-wrap gap-1">
                                {governanceAssignments.filter(ga => ga.personnelId === p.id).map(ga => {
                                  const typeLabel = ga.governanceType === 'PORTFOLIO' ? 'P' : ga.governanceType === 'COMMITTEE' ? 'J' : ga.governanceType === 'COORDINATOR' ? 'K' : 'L';
                                  const roleColor = ga.role === 'CHAIR' ? 'bg-rose-50 text-rose-700 border-rose-200' : ga.role === 'SECRETARY' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-blue-50 text-blue-700 border-blue-100';
                                  return (
                                    <span key={ga.id} className={`text-[9px] font-black px-1.5 py-0.5 rounded-md uppercase border ${roleColor}`}>
                                      {typeLabel}: {ga.entityName} ({ga.role} - {ga.raciRole})
                                    </span>
                                  );
                                })}
                                {governanceAssignments.filter(ga => ga.personnelId === p.id).length === 0 && (
                                  <span className="text-[10px] text-slate-400 italic font-semibold">Tiada Tugasan Sesi Ini</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => openTeacherModal(p)}
                                className="text-blue-600 hover:text-blue-800 p-1"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                onClick={() => deleteTeacher(p)}
                                className="text-rose-500 hover:text-rose-700 p-1"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {personnel.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-slate-400">
                            <AlertCircle size={32} className="mx-auto mb-2 opacity-30" />
                            <p className="font-bold text-xs">{personnelError ? 'Gagal mengakses Data Guru iSEPADU Core. Sila semak status sambungan Core.' : 'Tiada profil guru ditemui dalam iSEPADU Core SSOT.'}</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 3B: MYSG JAWATANKUASA & BEBAN TUGAS (V5 SSOT) */}
            {/* ======================================================== */}
            {activeSubTab === 'mysg_jawatankuasa' && (
              <MySGJawatankuasaTab
                activeSchoolCode={activeSchoolCode}
                displaySchoolName={displaySchoolName}
                selectedAcademicYear={selectedAcademicYear}
                availableYears={academicYears.map((y) => y.year)}
                onSelectAcademicYear={setSelectedAcademicYear}
                onAddNewAcademicYear={handleQuickAddAndSelectAcademicYear}
                personnel={personnel}
                currentUser={currentUser}
                items={mysgItems}
                loading={mysgLoading}
                onItemsChange={setMysgItems}
                onSynced={async () => {
                  await fetchGovernanceAssignments(selectedAcademicYear);
                  await fetchPersonnel();
                }}
                logAuditTrail={logAuditTrail}
              />
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 3C: CARTA ORGANISASI SEKOLAH (5 PAPARAN DINAMIK) */}
            {/* ======================================================== */}
            {activeSubTab === 'carta_organisasi' && (
              <CartaOrganisasiCenter
                schoolCode={activeSchoolCode}
                schoolName={displaySchoolName}
                schoolLogo={
                  schoolConfig?.schoolLogo ||
                  schoolSettings?.schoolLogo ||
                  schoolSettings?.logoUrl ||
                  ''
                }
                academicYear={selectedAcademicYear}
                availableYears={academicYears.map((y) => y.year)}
                onAcademicYearChange={setSelectedAcademicYear}
                personnel={personnel}
                mysgItems={mysgItems}
                classes={classes}
              />
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 4: CLASS CONFIGURATION */}
            {/* ======================================================== */}
            {activeSubTab === 'classes' && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                      Daftar Kelas Sesi {selectedAcademicYear}
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Disegerakkan secara automatik bersama data murid APDM ({activeEnrollments.length} murid aktif) dan Guru Kelas daripada Lantikan MySG.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 self-start">
                    <button
                      onClick={handleAutoSyncClassesFromStudentsAndMySG}
                      disabled={isSyncingClasses}
                      className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                    >
                      <RefreshCw size={14} className={isSyncingClasses ? 'animate-spin' : ''} />
                      {isSyncingClasses ? 'Menyegerak...' : 'Auto-Segerak (Murid & MySG)'}
                    </button>
                    <button
                      onClick={() => openAutoPromoteModal()}
                      className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                    >
                      <Sparkles size={14} /> Auto-Naik Kelas Pintar
                    </button>
                    <button
                      onClick={() => {
                        setEditingClassId(null);
                        setClassForm({ name: '', yearGroup: 4, classTeacherId: '' });
                        setShowClassModal(true);
                      }}
                      className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                    >
                      <Plus size={14} /> Tambah Kelas Baharu
                    </button>
                  </div>
                </div>

                {classSyncMessage && (
                  <div
                    className={`flex items-start justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-bold ${
                      classSyncMessage.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : classSyncMessage.type === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-sky-50 border-sky-200 text-sky-800'
                    }`}
                  >
                    <span>{classSyncMessage.text}</span>
                    <button
                      onClick={() => setClassSyncMessage(null)}
                      className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                {(classStudentStats.missingClassesCount > 0 || classStudentStats.needsMySGTeacherSync > 0) && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 rounded-2xl bg-indigo-50 border border-indigo-200">
                    <div className="text-xs text-indigo-900 font-semibold leading-relaxed">
                      <span className="font-black uppercase tracking-wide block mb-0.5">
                        Pengesanan Automatik Tersedia
                      </span>
                      {classStudentStats.missingClassesCount > 0 && (
                        <span>
                          Ditemui <strong>{classStudentStats.missingClassesCount} kelas</strong> daripada data murid APDM yang belum didaftarkan di sini (
                          {classStudentStats.detectedStudentClasses
                            .filter((d) => !d.alreadyExists)
                            .map((d) => `${d.name}: ${d.count}`)
                            .join(', ')}
                          ).{' '}
                        </span>
                      )}
                      {classStudentStats.needsMySGTeacherSync > 0 && (
                        <span>
                          <strong>{classStudentStats.needsMySGTeacherSync} Guru Kelas</strong> sedia dikemas kini daripada Lantikan MySG.
                        </span>
                      )}
                    </div>
                    <button
                      onClick={handleAutoSyncClassesFromStudentsAndMySG}
                      disabled={isSyncingClasses}
                      className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-black text-[11px] uppercase px-4 py-2 rounded-xl shadow-sm shrink-0 cursor-pointer"
                    >
                      Segerak Sekarang
                    </button>
                  </div>
                )}

                {activeEnrollments.length === 0 && studentMasters.length > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 rounded-2xl bg-amber-50 border border-amber-200">
                    <div className="text-xs text-amber-900 font-semibold">
                      <span className="font-black uppercase tracking-wide block mb-0.5">
                        Data Murid Ditemui Dalam Direktori Induk ({studentMasters.length} Murid)
                      </span>
                      {classStudentStats.unlinkedMastersForSession.length > 0 ? (
                        <span>
                          Terdapat <strong>{classStudentStats.unlinkedMastersForSession.length} murid</strong> bertanda Sesi {selectedAcademicYear} yang belum dihubungkan ke jadual kelas sesi ini. Klik <strong>Auto-Segerak</strong> di atas untuk pautan automatik.
                        </span>
                      ) : classStudentStats.otherSessionYears.length > 0 ? (
                        <span>
                          Tiada murid berdaftar untuk Sesi {selectedAcademicYear}. Data APDM yang diimport tersimpan di bawah Sesi <strong>{classStudentStats.otherSessionYears.join(', ')}</strong>. Sila tukar Sesi Aktif di bahagian atas.
                        </span>
                      ) : (
                        <span>
                          Murid dalam Direktori Induk belum ditempatkan ke kelas bagi Sesi {selectedAcademicYear}.
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => setActiveSubTab('students')}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-black text-[11px] uppercase px-4 py-2 rounded-xl shrink-0 cursor-pointer"
                    >
                      Buka Data Murid
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {daftarKelasCards.map((c) => {
                      const normName = String(c.name || '').trim().toUpperCase();
                      const isVirtualPra = c.id === '__PRASEKOLAH__';
                      const exactStudents = classStudentStats.enrollmentsByClassName.get(normName) || [];
                      const yearStudents = classStudentStats.enrollmentsByYear.get(Number(c.yearGroup)) || [];
                      const displayStudentList =
                        exactStudents.length > 0
                          ? exactStudents
                          : Number(c.yearGroup) === 0
                          ? yearStudents
                          : [];
                      const mysgGk = mysgGuruKelasByYear.get(Number(c.yearGroup));
                      const displayTeacherName = mysgGk?.teacherName || c.classTeacherName || '';
                      const isSyncedFromMysg = Boolean(mysgGk?.teacherName);
                      const hasDifferentNameStudents =
                        Number(c.yearGroup) !== 0 && exactStudents.length === 0 && yearStudents.length > 0;
                      const isSelected = selectedRosterClassKey === c.id;
                      const isPrasekolah = Number(c.yearGroup) === 0;

                      return (
                        <div
                          key={c.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => selectRosterClassCard(c)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectRosterClassCard(c);
                            }
                          }}
                          className={`border rounded-3xl p-6 relative group transition-all flex flex-col justify-between gap-4 cursor-pointer text-left ${
                            isSelected
                              ? 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-500/20 shadow-lg'
                              : isPrasekolah
                              ? 'bg-teal-50/40 border-teal-200 hover:border-teal-400 hover:shadow-md'
                              : 'bg-slate-50 border-slate-200 hover:border-blue-300 hover:shadow-md'
                          }`}
                        >
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-lg border ${
                                    isPrasekolah
                                      ? 'text-teal-700 bg-teal-50 border-teal-200'
                                      : 'text-blue-600 bg-blue-50 border-blue-100'
                                  }`}
                                >
                                  {isPrasekolah ? 'Prasekolah' : `Tahun ${c.yearGroup}`}
                                </span>
                                <span
                                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-lg border ${
                                    displayStudentList.length > 0
                                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                      : 'text-slate-500 bg-white border-slate-200'
                                  }`}
                                >
                                  {displayStudentList.length} Murid
                                </span>
                              </div>
                              <h4 className="text-xl font-black text-slate-800 uppercase mt-2">{c.name}</h4>
                            </div>
                            {!isVirtualPra && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditClassModal(c);
                                  }}
                                  title="Edit Kelas"
                                  className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteClass(c);
                                  }}
                                  title="Padam Kelas"
                                  className="p-1.5 text-rose-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="space-y-2.5">
                            <div className="bg-white p-4 rounded-2xl border border-slate-100 text-xs">
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest">
                                  Guru Kelas (Tanggungjawab Utama)
                                </span>
                                {isSyncedFromMysg && (
                                  <span className="text-[9px] font-black uppercase text-emerald-700 bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded">
                                    Segerak MySG
                                  </span>
                                )}
                              </div>
                              <p className={`font-extrabold uppercase ${displayTeacherName ? 'text-slate-800' : 'text-slate-400 italic'}`}>
                                {displayTeacherName || 'Belum Diisi (Semak Lantikan MySG)'}
                              </p>
                            </div>

                            {hasDifferentNameStudents && (
                              <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                                Ditemui {yearStudents.length} murid Tahun {c.yearGroup} di bawah nama kelas APDM:{' '}
                                <strong>
                                  {Array.from(new Set(yearStudents.map((s) => s.class))).join(', ')}
                                </strong>
                                . Klik Auto-Segerak untuk menjana kelas tersebut.
                              </p>
                            )}

                            <div className="flex items-center justify-between pt-1 text-[11px] font-bold">
                              <span className={isSelected ? 'text-blue-700' : isPrasekolah ? 'text-teal-700' : 'text-slate-500 group-hover:text-blue-600'}>
                                {isSelected ? '▼ Senarai murid sedang dibuka' : 'Klik untuk lihat senarai & naik kelas →'}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* INLINE STUDENT ROSTER & NAIK KELAS PANEL */}
                {selectedRosterClass && (
                  <div className="mt-6 bg-slate-50 border-2 border-blue-200 rounded-3xl p-6 space-y-5 shadow-inner">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-lg border ${
                              Number(selectedRosterClass.yearGroup) === 0
                                ? 'bg-teal-100 text-teal-800 border-teal-300'
                                : 'bg-blue-100 text-blue-800 border-blue-300'
                            }`}
                          >
                            {Number(selectedRosterClass.yearGroup) === 0
                              ? 'Prasekolah'
                              : `Tahun ${selectedRosterClass.yearGroup}`}
                          </span>
                          <h4 className="text-lg font-black uppercase text-slate-900">
                            Senarai Murid {selectedRosterClass.name} · Sesi {selectedAcademicYear}
                          </h4>
                          <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                            {selectedRosterStudents.length} Murid
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 font-semibold mt-1">
                          Lelaki: <strong>{selectedRosterStudents.filter((s) => String(s.gender || '').toUpperCase().startsWith('L')).length}</strong> ·{' '}
                          Perempuan: <strong>{selectedRosterStudents.filter((s) => String(s.gender || '').toUpperCase().startsWith('P')).length}</strong>
                          {(mysgGuruKelasByYear.get(Number(selectedRosterClass.yearGroup))?.teacherName || selectedRosterClass.classTeacherName) && (
                            <>
                              {' '}· Guru Kelas:{' '}
                              <strong className="uppercase text-slate-700">
                                {mysgGuruKelasByYear.get(Number(selectedRosterClass.yearGroup))?.teacherName ||
                                  selectedRosterClass.classTeacherName}
                              </strong>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            openStudentModal(
                              null,
                              Number(selectedRosterClass.yearGroup) === 0
                                ? '__PRASEKOLAH__'
                                : selectedRosterClass.id
                            )
                          }
                          className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-3.5 py-2 rounded-xl shadow-sm cursor-pointer"
                        >
                          <Plus size={14} /> Daftar Murid Ke {selectedRosterClass.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => openAutoPromoteModal()}
                          className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase px-3.5 py-2 rounded-xl shadow-sm cursor-pointer"
                        >
                          <Sparkles size={14} /> Naik Kelas Semua Aliran
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRosterClassKey(null);
                            setRosterSelectedIds([]);
                            setRosterSearch('');
                          }}
                          className="p-2 bg-white hover:bg-slate-200 text-slate-500 border border-slate-200 rounded-xl cursor-pointer"
                          title="Tutup Senarai"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </div>

                    {/* Search + Inline Naik Kelas Control Bar */}
                    {selectedRosterStudents.length > 0 && (
                      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4">
                        <div className="flex flex-wrap items-center gap-2.5 flex-1">
                          <div className="relative flex-1 min-w-[200px] max-w-sm">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={rosterSearch}
                              onChange={(e) => setRosterSearch(e.target.value)}
                              placeholder="Cari nama / No. KP (IC)..."
                              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <span className="text-xs font-extrabold text-slate-600">
                            {rosterSelectedIds.length} / {selectedRosterStudents.length} dipilih
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-black uppercase text-slate-400">
                            Naik / Pindah Ke:
                          </span>
                          <input
                            type="text"
                            value={rosterTargetSession}
                            onChange={(e) => setRosterTargetSession(e.target.value)}
                            placeholder="Sesi (cth: 2028)"
                            className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-black text-slate-800 text-center focus:outline-none focus:border-blue-500"
                          />
                          <select
                            value={rosterTargetClass}
                            onChange={(e) => setRosterTargetClass(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-black text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            <option value="PRASEKOLAH">PRASEKOLAH</option>
                            <option value="TAHUN 1">TAHUN 1</option>
                            <option value="TAHUN 2">TAHUN 2</option>
                            <option value="TAHUN 3">TAHUN 3</option>
                            <option value="TAHUN 4">TAHUN 4</option>
                            <option value="TAHUN 5">TAHUN 5</option>
                            <option value="TAHUN 6">TAHUN 6</option>
                            {Array.from(
                              new Set(
                                classes
                                  .map((c) => String(c.name || '').trim().toUpperCase())
                                  .filter(
                                    (n) =>
                                      n &&
                                      ![
                                        'PRASEKOLAH',
                                        'TAHUN 1',
                                        'TAHUN 2',
                                        'TAHUN 3',
                                        'TAHUN 4',
                                        'TAHUN 5',
                                        'TAHUN 6',
                                      ].includes(n)
                                  )
                              )
                            ).map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                            <option value="__ALUMNI__">TAMAT SEKOLAH (ALUMNI)</option>
                          </select>
                          <button
                            type="button"
                            disabled={isPromotingFromRoster || rosterSelectedIds.length === 0}
                            onClick={handleRosterPromoteStudents}
                            className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-black text-xs uppercase px-4 py-2 rounded-xl shadow-sm transition-all cursor-pointer"
                          >
                            {isPromotingFromRoster ? (
                              <RefreshCw size={13} className="animate-spin" />
                            ) : (
                              <ArrowRight size={13} />
                            )}
                            <span>
                              {rosterTargetClass === '__ALUMNI__'
                                ? `Tamatkan (${rosterSelectedIds.length})`
                                : rosterTargetSession === selectedAcademicYear
                                ? `Pindah Kelas (${rosterSelectedIds.length})`
                                : `Naik Kelas (${rosterSelectedIds.length})`}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Student List Table */}
                    {selectedRosterStudents.length === 0 ? (
                      <div className="bg-white border border-dashed border-slate-300 rounded-2xl py-10 px-6 text-center space-y-3">
                        <Users size={34} className="mx-auto text-slate-300" />
                        <p className="text-sm font-bold text-slate-600">
                          Belum ada murid didaftarkan dalam {selectedRosterClass.name} bagi Sesi {selectedAcademicYear}.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              openStudentModal(
                                null,
                                Number(selectedRosterClass.yearGroup) === 0
                                  ? '__PRASEKOLAH__'
                                  : selectedRosterClass.id
                              )
                            }
                            className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-sm cursor-pointer"
                          >
                            <Plus size={14} /> Daftar Murid Baharu ({selectedRosterClass.name})
                          </button>
                          {Number(selectedRosterClass.yearGroup) === 0 && (
                            <button
                              type="button"
                              onClick={async () => {
                                await ensurePrasekolahClassDoc(selectedAcademicYear);
                                setClassSyncMessage({
                                  type: 'success',
                                  text: `Kelas PRASEKOLAH Sesi ${selectedAcademicYear} telah diaktifkan dalam sistem.`,
                                });
                              }}
                              className="inline-flex items-center gap-1.5 bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-sm cursor-pointer"
                            >
                              <CheckCircle2 size={14} /> Aktifkan Kelas Prasekolah
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="overflow-x-auto bg-white border border-slate-200 rounded-2xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200">
                              <th className="py-3 px-3 w-10 text-center">
                                <input
                                  type="checkbox"
                                  checked={
                                    filteredRosterStudents.length > 0 &&
                                    filteredRosterStudents.every((s) =>
                                      rosterSelectedIds.includes(s.student_id)
                                    )
                                  }
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setRosterSelectedIds(
                                        Array.from(
                                          new Set([
                                            ...rosterSelectedIds,
                                            ...filteredRosterStudents.map((s) => s.student_id),
                                          ])
                                        )
                                      );
                                    } else {
                                      const visibleIds = new Set(
                                        filteredRosterStudents.map((s) => s.student_id)
                                      );
                                      setRosterSelectedIds((prev) =>
                                        prev.filter((id) => !visibleIds.has(id))
                                      );
                                    }
                                  }}
                                  className="rounded cursor-pointer"
                                />
                              </th>
                              <th className="py-3 px-3 w-12 text-center">Bil</th>
                              <th className="py-3 px-3 w-40">No. KP / IC</th>
                              <th className="py-3 px-3">Nama Murid</th>
                              <th className="py-3 px-3 w-24 text-center">Jantina</th>
                              <th className="py-3 px-3 w-36">Kaum</th>
                              <th className="py-3 px-3 w-36">Tel. Waris</th>
                              <th className="py-3 px-3 w-20 text-center">Edit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredRosterStudents.map((st, idx) => {
                              const checked = rosterSelectedIds.includes(st.student_id);
                              const master = studentMasters.find(
                                (m) => m.student_id === st.student_id
                              );
                              const isMale = String(st.gender || master?.gender || '')
                                .toUpperCase()
                                .startsWith('L');
                              const icDisplay = formatStudentIcDisplay(st, master);
                              return (
                                <tr
                                  key={st.id || st.student_id}
                                  onClick={() =>
                                    setRosterSelectedIds((prev) =>
                                      prev.includes(st.student_id)
                                        ? prev.filter((id) => id !== st.student_id)
                                        : [...prev, st.student_id]
                                    )
                                  }
                                  className={`cursor-pointer transition-colors ${
                                    checked ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <td className="py-2.5 px-3 text-center">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {}}
                                      className="rounded cursor-pointer"
                                    />
                                  </td>
                                  <td className="py-2.5 px-3 text-center font-bold text-slate-400">
                                    {idx + 1}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono font-bold text-slate-600 whitespace-nowrap">
                                    {icDisplay}
                                  </td>
                                  <td className="py-2.5 px-3 font-black uppercase text-slate-800">
                                    {st.name}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        isMale
                                          ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                          : 'bg-pink-50 text-pink-700 border border-pink-200'
                                      }`}
                                    >
                                      {isMale ? 'Lelaki' : 'Perempuan'}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 font-semibold text-slate-600 uppercase">
                                    {st.race || master?.race || '-'}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-slate-600">
                                    {st.guardianPhone || master?.phone || '-'}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (master) openStudentModal(master, '');
                                      }}
                                      disabled={!master}
                                      title="Edit Profil Murid"
                                      className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-30 rounded-lg cursor-pointer"
                                    >
                                      <Edit3 size={14} />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ======================================================== */}
            {/* ======================================================== */}
            {/* SUB-TAB 5: SUBJECT ALLOCATION */}
            {/* ======================================================== */}
            {activeSubTab === 'subject_allocations' && (
              <div className="space-y-6">
                {/* View Switcher Bar */}
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setAllocationViewMode('matrix')}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        allocationViewMode === 'matrix'
                          ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      Matriks Jadual Mengajar (T1–T6)
                    </button>
                    <button
                      onClick={() => setAllocationViewMode('table')}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        allocationViewMode === 'table'
                          ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      Senarai Agihan Rekod ({allocations.length})
                    </button>
                  </div>

                  {allocationViewMode === 'table' && (
                    <button
                      onClick={() => {
                        setAllocationForm({ teacherId: '', classId: '', subjectName: '', periodsPerWeek: 4, role: 'MAIN' });
                        setShowAllocModal(true);
                      }}
                      className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-4 py-2 rounded-xl shadow-md transition-all self-start cursor-pointer"
                    >
                      <Plus size={14} /> Agih Tugas Baharu
                    </button>
                  )}
                </div>

                {allocationViewMode === 'matrix' ? (
                  <TimetableSystem
                    activeAcademicYear={selectedAcademicYear || '2027'}
                    schoolCode={activeSchoolCode}
                    schoolName={displaySchoolName}
                    currentUser={currentUser}
                  />
                ) : (
                  <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                      <div>
                        <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                          Senarai Rekod Agihan Mengajar Subjek
                        </h3>
                        <p className="text-xs text-slate-400 mt-1">
                          Rekod agihan guru kepada subjek dan kelas tertentu bagi Sesi Akademik {selectedAcademicYear}.
                        </p>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
                            <th className="px-6 py-4">Guru</th>
                            <th className="px-6 py-4">Kelas</th>
                            <th className="px-6 py-4">Subjek</th>
                            <th className="px-6 py-4">Kadar Masa (Siri Pertemuan)</th>
                            <th className="px-6 py-4">Peranan Pengajaran</th>
                            <th className="px-6 py-4 text-right">Tindakan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
                          {allocations.map(a => (
                            <tr key={a.id} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-6 py-4 text-slate-950 uppercase">{a.teacherName}</td>
                              <td className="px-6 py-4 uppercase text-slate-500">{a.className}</td>
                              <td className="px-6 py-4 text-blue-600 uppercase">{a.subjectName}</td>
                              <td className="px-6 py-4">{a.periodsPerWeek} Siri / Minggu</td>
                              <td className="px-6 py-4">
                                <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-lg ${a.role === 'MAIN' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                                  {a.role}
                                </span>
                              </td>
                              <td className="px-6 py-4 text-right">
                                <button
                                  onClick={() => deleteAllocation(a.id)}
                                  className="text-rose-500 hover:text-rose-700 cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                          {allocations.length === 0 && (
                            <tr>
                              <td colSpan={6} className="py-16 text-center text-slate-400 italic font-bold">
                                Tiada rekod agihan mengajar untuk sesi ini.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 6: STUDENT MASTER & PROMOTION */}
            {/* ======================================================== */}
            {activeSubTab === 'students' && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md space-y-8">
                {studentActionMessage && (
                  <div
                    className={`flex items-start justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-bold ${
                      studentActionMessage.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : studentActionMessage.type === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-sky-50 border-sky-200 text-sky-800'
                    }`}
                  >
                    <span>{studentActionMessage.text}</span>
                    <button
                      onClick={() => setStudentActionMessage(null)}
                      className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                {/* 1. Student Directory */}
                <div>
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                        Direktori & Profil Murid Induk (Student Master)
                      </h3>
                      <p className="text-xs text-slate-400 mt-1">
                        Profil statik biografi murid ({studentMasters.length} rekod). Penempatan & naik kelas diuruskan di bahagian bawah.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => {
                          setActiveSubTab('import');
                          setImportMode('apdm_student');
                        }}
                        className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                      >
                        <UploadCloud size={14} /> Import APDM (.xlsx)
                      </button>
                      <button
                        onClick={() => openStudentModal(null, '__PRASEKOLAH__')}
                        className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                      >
                        <Plus size={14} /> Tambah Murid Prasekolah
                      </button>
                      <button
                        onClick={() => openStudentModal(null)}
                        className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                      >
                        <Plus size={14} /> Daftar Murid Baharu
                      </button>
                      <button
                        onClick={() => setShowEnrollmentModal(true)}
                        className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                      >
                        <Plus size={14} /> Hubungkan Kelas Murid
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-slate-200 max-h-96">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
                          <th className="px-6 py-4">No. KP / IC</th>
                          <th className="px-6 py-4">Nama Murid</th>
                          <th className="px-6 py-4">Kelas ({selectedAcademicYear})</th>
                          <th className="px-6 py-4">Jantina</th>
                          <th className="px-6 py-4">Kaum</th>
                          <th className="px-6 py-4 text-right">Tindakan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
                        {studentMasters.map(s => {
                          const curEnroll = enrollmentByStudentId.get(s.student_id);
                          return (
                            <tr key={s.student_id} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-6 py-4 font-mono text-slate-600 whitespace-nowrap">
                                {formatStudentIcDisplay(s, curEnroll)}
                              </td>
                              <td className="px-6 py-4 text-slate-900 uppercase">
                                <button
                                  type="button"
                                  onClick={() => setActiveProfileStudentId(s.student_id)}
                                  className="text-left font-bold text-slate-900 hover:text-blue-600 hover:underline uppercase transition-colors cursor-pointer flex items-center gap-1.5"
                                  title="Klik untuk buka Profil Lengkap Murid & Maklumat Kecemasan"
                                >
                                  <span>{s.name}</span>
                                  <span className="text-[10px] text-blue-500 font-normal">📋</span>
                                </button>
                              </td>
                              <td className="px-6 py-4">
                                {curEnroll ? (
                                  <span className="text-[10px] font-black uppercase text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                                    {curEnroll.class}
                                  </span>
                                ) : s.currentClass ? (
                                  <span className="text-[10px] font-black uppercase text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg">
                                    {s.currentClass} ({s.academicYear || '-'})
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-bold uppercase text-slate-400">
                                    Belum Ada Kelas
                                  </span>
                                )}
                              </td>
                              <td className="px-6 py-4">{s.gender === 'P' ? 'Perempuan' : 'Lelaki'}</td>
                              <td className="px-6 py-4">{s.race}</td>
                              <td className="px-6 py-4 text-right">
                                <button
                                  onClick={() => openStudentModal(s)}
                                  className="text-blue-600 hover:text-blue-800 p-1 cursor-pointer"
                                >
                                  <Edit3 size={14} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 2. Active Enrollments & Promotions */}
                <div className="border-t border-slate-200 pt-8">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                    <div>
                      <h3 className="text-lg font-black italic uppercase tracking-tight text-slate-800">
                        Penempatan & Kenaikan Kelas Sesi {selectedAcademicYear}
                      </h3>
                      <p className="text-xs text-slate-400 mt-1">
                        Pilih murid untuk naik kelas secara manual, atau guna Auto-Naik Kelas Pintar (Prasekolah → T1 → T2 → ... → T6). Sejarah sesi lama kekal terpelihara.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeEnrollments.length > 0 && (
                        <select
                          value={promoClassFilter}
                          onChange={(e) => {
                            setPromoClassFilter(e.target.value);
                            setSelectedPromoStudents([]);
                          }}
                          className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 focus:outline-none"
                        >
                          <option value="ALL">Semua Kelas ({activeEnrollments.length})</option>
                          {availableEnrollmentClassNames.map((cls) => (
                            <option key={cls} value={cls}>
                              {cls} ({activeEnrollments.filter((a) => String(a.class || '').trim().toUpperCase() === cls).length})
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        onClick={() => openAutoPromoteModal()}
                        className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
                      >
                        <Sparkles size={14} /> Auto-Naik Kelas
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
                    {/* Active Enrollment Table */}
                    <div className="lg:col-span-3 overflow-x-auto rounded-2xl border border-slate-200">
                      {activeEnrollments.length === 0 ? (
                        <div className="py-14 px-6 text-center space-y-4 bg-slate-50/70">
                          <GraduationCap size={38} className="mx-auto text-slate-300" />
                          <div className="space-y-1">
                            <p className="text-sm font-black text-slate-700">
                              Tiada penempatan kelas murid bagi Sesi {selectedAcademicYear} lagi.
                            </p>
                            {otherSessionCounts.length > 0 ? (
                              <p className="text-xs text-slate-500 font-semibold max-w-lg mx-auto">
                                Data murid ditemui dalam{' '}
                                <strong>
                                  {otherSessionCounts.map((o) => `Sesi ${o.year} (${o.count} murid)`).join(', ')}
                                </strong>
                                . Anda boleh terus naikkan semua murid ke Sesi {selectedAcademicYear} dengan satu klik.
                              </p>
                            ) : (
                              <p className="text-xs text-slate-500 font-semibold">
                                Sila import fail APDM (.xlsx) atau tambah murid Prasekolah secara manual terlebih dahulu.
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                            {otherSessionCounts.length > 0 && (
                              <>
                                <button
                                  onClick={() => openAutoPromoteModal(otherSessionCounts[0].year, selectedAcademicYear)}
                                  className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase px-5 py-2.5 rounded-xl shadow-md cursor-pointer"
                                >
                                  <Sparkles size={14} /> Auto-Naik Kelas ({otherSessionCounts[0].year} → {selectedAcademicYear})
                                </button>
                                <button
                                  onClick={() => setSelectedAcademicYear(otherSessionCounts[0].year)}
                                  className="inline-flex items-center gap-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl cursor-pointer"
                                >
                                  Tukar ke Sesi {otherSessionCounts[0].year}
                                </button>
                              </>
                            )}
                            <button
                              onClick={() => openStudentModal(null, '__PRASEKOLAH__')}
                              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-4 py-2.5 rounded-xl cursor-pointer"
                            >
                              <Plus size={14} /> Tambah Murid Prasekolah
                            </button>
                          </div>
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
                              <th className="px-4 py-4 w-10">
                                <input
                                  type="checkbox"
                                  onChange={(e) => {
                                    if (e.target.checked) setSelectedPromoStudents(filteredPromoEnrollments.map(ae => ae.student_id));
                                    else setSelectedPromoStudents([]);
                                  }}
                                  checked={
                                    filteredPromoEnrollments.length > 0 &&
                                    selectedPromoStudents.length === filteredPromoEnrollments.length
                                  }
                                />
                              </th>
                              <th className="px-6 py-4">No. KP / IC</th>
                              <th className="px-6 py-4">Nama</th>
                              <th className="px-6 py-4">Kelas Semasa</th>
                              <th className="px-6 py-4">Tahun / Aliran</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
                            {filteredPromoEnrollments.map(ae => {
                              const master = studentMasters.find(m => m.student_id === ae.student_id);
                              return (
                              <tr key={ae.id} className="hover:bg-slate-50/50 transition-colors">
                                <td className="px-4 py-4">
                                  <input
                                    type="checkbox"
                                    checked={selectedPromoStudents.includes(ae.student_id)}
                                    onChange={(e) => {
                                      if (e.target.checked) setSelectedPromoStudents([...selectedPromoStudents, ae.student_id]);
                                      else setSelectedPromoStudents(selectedPromoStudents.filter(id => id !== ae.student_id));
                                    }}
                                  />
                                </td>
                                <td className="px-6 py-4 font-mono text-slate-600 whitespace-nowrap">
                                  {formatStudentIcDisplay(ae, master)}
                                </td>
                                <td className="px-6 py-4 text-slate-900 uppercase">
                                  <button
                                    type="button"
                                    onClick={() => setActiveProfileStudentId(ae.student_id)}
                                    className="text-left font-bold text-slate-900 hover:text-blue-600 hover:underline uppercase transition-colors cursor-pointer flex items-center gap-1.5"
                                    title="Klik untuk buka Profil Lengkap Murid & Maklumat Kecemasan"
                                  >
                                    <span>{ae.name}</span>
                                    <span className="text-[10px] text-blue-500 font-normal">📋</span>
                                  </button>
                                </td>
                                <td className="px-6 py-4 uppercase text-blue-600">{ae.class}</td>
                                <td className="px-6 py-4">{formatYearLevelLabel(ae.year)}</td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>

                    {/* Promotion Panel */}
                    <div className="bg-slate-900 text-white p-6 rounded-3xl flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-2 mb-3 text-blue-400">
                          <Sparkles size={20} />
                          <h4 className="text-xs font-black uppercase tracking-wider">Kenaikan Kelas Pintar</h4>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed mb-4">
                          Guna naik kelas automatik untuk semua aliran sekali gus, atau tanda murid secara manual di sebelah kiri.
                        </p>

                        <button
                          onClick={() => openAutoPromoteModal()}
                          className="w-full mb-5 bg-emerald-500 hover:bg-emerald-600 text-white font-black text-[11px] uppercase py-2.5 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md"
                        >
                          <Sparkles size={14} /> Auto-Naik Semua Aliran
                        </button>

                        <div className="border-t border-slate-800 pt-4 space-y-4">
                          <div>
                            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Pilih Sesi Sasaran</label>
                            <select
                              value={promoTargetYear}
                              onChange={(e) => setPromoTargetYear(e.target.value)}
                              className="w-full bg-slate-800 text-white text-xs border border-slate-700 rounded-xl px-4 py-2.5 focus:outline-none"
                            >
                              <option value="">-- Pilih Sesi --</option>
                              {academicYears.map(ay => (
                                <option key={ay.year} value={ay.year}>{ay.year}</option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Pilih Kelas Sasaran</label>
                            <select
                              value={promoTargetClassId}
                              onChange={(e) => setPromoTargetClassId(e.target.value)}
                              className="w-full bg-slate-800 text-white text-xs border border-slate-700 rounded-xl px-4 py-2.5 focus:outline-none"
                            >
                              <option value="">-- Pilih Kelas --</option>
                              {promoClasses.map(c => (
                                <option key={c.id} value={c.id}>{c.name} ({formatYearLevelLabel(c.yearGroup)})</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>

                      <div className="mt-6">
                        <div className="text-xs text-slate-400 mb-2">
                          Murid Terpilih: <strong className="text-white text-sm">{selectedPromoStudents.length}</strong>
                        </div>
                        <button
                          onClick={handlePromoteStudents}
                          disabled={selectedPromoStudents.length === 0 || !promoTargetYear || !promoTargetClassId}
                          className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-800 disabled:text-slate-600 text-white font-extrabold text-xs uppercase py-3 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
                        >
                          Laksanakan Naik Kelas <ArrowRight size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 7: INCREMENTAL DATA STORE IMPORT */}
            {/* ======================================================== */}
            {/* ======================================================== */}
            {/* SUB-TAB 7: GURU GOOGLE SHEET IMPORT & IDS IMPORT */}
            {/* ======================================================== */}
            {activeSubTab === 'import' && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md space-y-8">
                {/* Header & Sub-Mode Switcher */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-6">
                  <div>
                    <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800 flex items-center gap-2">
                      <FileSpreadsheet className="text-emerald-600" size={24} />
                      Import Data Induk (SSOT)
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Penyelarasan automatik terus dari Google Sheet rasmi sekolah atau fail CSV/XLSX ke dalam SSOT.
                    </p>
                  </div>

                  <div className="flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 gap-1">
                    <button
                      type="button"
                      onClick={() => setImportMode('apdm_student')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black uppercase transition-all ${
                        importMode === 'apdm_student'
                          ? 'bg-indigo-600 text-white shadow-md'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <GraduationCap size={14} />
                      Import APDM Murid (.xlsx)
                      <span className="bg-indigo-500/30 text-[9px] px-1.5 py-0.5 rounded-full ml-1">SSOT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('google_sheet_guru')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black uppercase transition-all ${
                        importMode === 'google_sheet_guru'
                          ? 'bg-emerald-600 text-white shadow-md'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <FileSpreadsheet size={14} />
                      Import Guru Google Sheet
                      <span className="bg-emerald-500/30 text-[9px] px-1.5 py-0.5 rounded-full ml-1">SSOT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('ids_text')}
                      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black uppercase transition-all ${
                        importMode === 'ids_text'
                          ? 'bg-slate-900 text-white shadow-md'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Clipboard size={14} />
                      Import Teks / IDS Manual
                    </button>
                  </div>
                </div>

                {/* MODE 1: DIRECT GURU GOOGLE SHEET IMPORT */}
                {importMode === 'google_sheet_guru' && (
                  <div className="space-y-8">
                    {/* Input Controls Card */}
                    <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 space-y-6">
                      <div className="flex items-start gap-4">
                        <div className="p-3 bg-emerald-100 text-emerald-800 rounded-2xl">
                          <LinkIcon size={24} />
                        </div>
                        <div className="flex-1">
                          <h4 className="text-sm font-black uppercase text-slate-900 tracking-wide">
                            Pautan Google Sheets Rasmi Staf / Guru
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Sistem akan mengekstrak ID Spreadsheet dan memuat turun jadual secara selamat melalui protokol eksport Google.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <div>
                          <label className="block text-xs font-black uppercase text-slate-500 mb-2">
                            URL Google Sheets
                          </label>
                          <div className="flex gap-3">
                            <input
                              type="url"
                              value={guruSheetUrl}
                              onChange={(e) => setGuruSheetUrl(e.target.value)}
                              placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0"
                              className="flex-1 bg-white border border-slate-300 rounded-2xl px-4 py-3 text-xs font-mono text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200"
                            />
                            <button
                              type="button"
                              onClick={handleGuruSheetFetch}
                              disabled={guruImportLoading || (!guruSheetUrl.trim() && !guruCsvData.trim())}
                              className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-extrabold text-xs uppercase px-6 py-3 rounded-2xl transition-all shadow-md flex items-center gap-2 cursor-pointer"
                            >
                              {guruImportLoading ? (
                                <>
                                  <RefreshCw size={14} className="animate-spin" />
                                  Memproses...
                                </>
                              ) : (
                                <>
                                  <Sparkles size={14} />
                                  Muat Turun & Jana Pra-tonton
                                </>
                              )}
                            </button>
                          </div>
                          <span className="block text-[11px] text-slate-400 mt-1.5 italic">
                            * Nota: Pastikan tetapan perkongsian lembaran kerja Google Sheets adalah "Anyone with the link can view" (Sesiapa dengan pautan boleh lihat).
                          </span>
                        </div>

                        {/* File upload fallback */}
                        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-black uppercase text-slate-400">Pilihan Gantian:</span>
                            <label className="flex items-center gap-2 bg-white hover:bg-slate-100 border border-slate-300 px-4 py-2 rounded-xl text-xs font-extrabold text-slate-700 cursor-pointer transition-colors shadow-sm">
                              <UploadCloud size={14} className="text-slate-500" />
                              {guruFileName ? `Fail: ${guruFileName}` : 'Muat Naik Fail CSV / XLSX'}
                              <input
                                type="file"
                                accept=".csv,.txt,.xlsx"
                                onChange={handleGuruFileUpload}
                                className="hidden"
                              />
                            </label>
                            {guruCsvData && (
                              <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                                <Check size={12} /> Data fail sedia ({guruCsvData.length} bait)
                              </span>
                            )}
                          </div>

                          {(guruSheetUrl || guruCsvData || guruPreviewResponse) && (
                            <button
                              type="button"
                              onClick={handleGuruReset}
                              className="text-xs font-bold text-slate-500 hover:text-slate-800 underline transition-colors"
                            >
                              Set Semula Input
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* In-View Guru Import / Fetch Error Banner */}
                    {guruImportError && (
                      <div className="p-5 bg-rose-50 border border-rose-200 rounded-3xl text-rose-800 text-xs flex items-start justify-between gap-3 shadow-sm">
                        <div className="flex items-start gap-3">
                          <AlertCircle size={20} className="text-rose-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-extrabold text-sm block">Ralat Capaian / Muat Naik:</span>
                            <p className="mt-1 leading-relaxed">{guruImportError}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setGuruImportError(null)}
                          className="text-rose-400 hover:text-rose-700 p-1"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}

                    {/* In-View Commit Error Banner */}
                    {guruCommitError && (
                      <div className="p-6 bg-rose-50 border-2 border-rose-300 rounded-3xl text-rose-900 shadow-md flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <AlertTriangle size={24} className="text-rose-600 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <h4 className="font-black text-sm uppercase tracking-wide text-rose-950">
                                {guruCommitError.title}
                              </h4>
                              <span className="text-[9px] font-black uppercase bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full">
                                Fail-Closed (Tiada Penulisan Data)
                              </span>
                            </div>
                            <p className="text-xs text-rose-800 leading-relaxed font-medium">
                              {guruCommitError.message}
                            </p>
                            {guruCommitError.details && (
                              <p className="text-[11px] font-mono text-rose-700 bg-rose-100 p-2 rounded-xl mt-1.5 border border-rose-200">
                                {guruCommitError.details}
                              </p>
                            )}
                            <p className="text-[11px] text-rose-600 italic mt-1">
                              * Pangkalan data Core dan Attendance kekal selamat tanpa sebarang data separa.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setGuruCommitError(null)}
                          className="text-rose-400 hover:text-rose-700 p-1"
                        >
                          <X size={18} />
                        </button>
                      </div>
                    )}

                    {/* Persistent Commit Success Panel */}
                    {(guruCommitSuccess || guruCommitResult) && (
                      <div className="p-6 bg-emerald-50 border border-emerald-300 rounded-3xl text-emerald-950 flex flex-col md:flex-row items-center justify-between gap-4 shadow-md">
                        <div className="flex items-center gap-4">
                          <div className="p-2.5 bg-emerald-100 rounded-2xl text-emerald-700 shrink-0">
                            <CheckCircle2 size={32} />
                          </div>
                          <div>
                            <span className="font-black text-sm uppercase block text-emerald-950 tracking-wide">
                              Komit Guru SSOT Berjaya!
                            </span>
                            <span className="text-xs text-emerald-800 block mt-0.5">
                              Sebanyak <strong>{guruCommitSuccess?.committedCount || guruCommitResult?.committedCount}</strong> profil guru telah berjaya dikomit ke dalam pangkalan data SSOT <strong>iSEPADU Core</strong>.
                            </span>
                            <span className="text-[11px] text-emerald-700 block mt-1 font-mono">
                              Sasaran: {guruCommitSuccess?.target || 'gen-lang-client-0384285333/ai-studio-9da55e18-8b12-4090-9356-16a74f3c27e2'} | Sesi ID: {guruCommitSuccess?.sessionId || guruCommitResult?.sessionId}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setActiveSubTab('personnel')}
                            className="bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs uppercase px-4 py-2.5 rounded-xl transition-all shadow-sm cursor-pointer flex items-center gap-1.5"
                          >
                            <Users size={14} /> Lihat Profil Guru
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveSubTab('audit')}
                            className="bg-slate-900 hover:bg-slate-800 text-white font-black text-xs uppercase px-4 py-2.5 rounded-xl transition-all shadow-sm cursor-pointer flex items-center gap-1.5"
                          >
                            <History size={14} /> Lihat Sejarah Import
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Preview Dashboard */}
                    {guruPreviewResponse && (
                      <div className="space-y-6">
                        {/* Summary Counters */}
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-black uppercase text-slate-400 tracking-wider">
                              Keputusan Analisis Pra-tonton ({guruPreviewResponse.totalRows} Jumlah Baris)
                            </span>
                            <span className="text-xs font-mono text-slate-500">
                              Sesi Pra-tonton: {guruPreviewResponse.sessionId}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                            <div className="bg-emerald-50 text-emerald-900 p-4 rounded-2xl border border-emerald-200">
                              <span className="block text-[9px] font-black uppercase tracking-wider text-emerald-700">Baharu (NEW)</span>
                              <span className="text-2xl font-black">{guruPreviewResponse.summary?.new ?? 0}</span>
                              <span className="block text-[10px] text-emerald-600 mt-0.5">Akan ditambah ke SSOT</span>
                            </div>
                            <div className="bg-blue-50 text-blue-900 p-4 rounded-2xl border border-blue-200">
                              <span className="block text-[9px] font-black uppercase tracking-wider text-blue-700">Sepadan (MATCHED)</span>
                              <span className="text-2xl font-black">{guruPreviewResponse.summary?.matched ?? 0}</span>
                              <span className="block text-[10px] text-blue-600 mt-0.5">Data sudah lengkap</span>
                            </div>
                            <div className="bg-amber-50 text-amber-900 p-4 rounded-2xl border border-amber-200">
                              <span className="block text-[9px] font-black uppercase tracking-wider text-amber-700">Kemaskini (UPDATE)</span>
                              <span className="text-2xl font-black">{guruPreviewResponse.summary?.update ?? 0}</span>
                              <span className="block text-[10px] text-amber-600 mt-0.5">Nilai baharu dikesan</span>
                            </div>
                            <div className="bg-rose-50 text-rose-900 p-4 rounded-2xl border border-rose-200">
                              <span className="block text-[9px] font-black uppercase tracking-wider text-rose-700">Konflik (CONFLICT)</span>
                              <span className="text-2xl font-black text-rose-600">{guruPreviewResponse.summary?.conflict ?? 0}</span>
                              <span className="block text-[10px] text-rose-600 mt-0.5">Percanggahan identiti</span>
                            </div>
                            <div className="bg-purple-50 text-purple-900 p-4 rounded-2xl border border-purple-200">
                              <span className="block text-[9px] font-black uppercase tracking-wider text-purple-700">Pendua (DUPLICATE)</span>
                              <span className="text-2xl font-black">{guruPreviewResponse.summary?.duplicate ?? 0}</span>
                              <span className="block text-[10px] text-purple-600 mt-0.5">Berulang dalam lembaran</span>
                            </div>
                            <div className="bg-slate-100 text-slate-800 p-4 rounded-2xl border border-slate-200">
                              <span className="block text-[9px] font-black uppercase tracking-wider text-slate-500">Tidak Sah (INVALID)</span>
                              <span className="text-2xl font-black">{guruPreviewResponse.summary?.invalid ?? 0}</span>
                              <span className="block text-[10px] text-slate-500 mt-0.5">Tiada nama lengkap</span>
                            </div>
                          </div>
                        </div>

                        {/* Detected Columns Chip Bar */}
                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                          <span className="block text-[10px] font-black uppercase text-slate-500 mb-2">
                            Lajur Lembaran Dikesan ({guruPreviewResponse.columnsDetected.length} Lajur):
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {guruPreviewResponse.columnsDetected.map((col, idx) => (
                              <span
                                key={idx}
                                className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-[10px] font-mono font-bold text-slate-700"
                              >
                                {col}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Data Rows Preview Table */}
                        <div className="border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
                          <div className="max-h-96 overflow-y-auto">
                            <table className="w-full text-left border-collapse">
                              <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 z-10">
                                <tr className="text-slate-500 text-[10px] font-black uppercase tracking-wider">
                                  <th className="px-4 py-3">Bil</th>
                                  <th className="px-4 py-3">Nama Guru</th>
                                  <th className="px-4 py-3">No. Fail / KP</th>
                                  <th className="px-4 py-3">Jawatan / Gred</th>
                                  <th className="px-4 py-3">Opsyen Major / Minor</th>
                                  <th className="px-4 py-3">Emel / Telefon</th>
                                  <th className="px-4 py-3">Status Resolusi</th>
                                  <th className="px-4 py-3">Sebab & Perincian</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 text-xs">
                                {guruPreviewResponse.rows.map((row) => (
                                  <tr
                                    key={row.rowNumber}
                                    className={`hover:bg-slate-50/70 transition-colors ${
                                      row.status === 'CONFLICT'
                                        ? 'bg-rose-50/40'
                                        : row.status === 'NEW'
                                        ? 'bg-emerald-50/20'
                                        : row.status === 'UPDATE'
                                        ? 'bg-amber-50/20'
                                        : ''
                                    }`}
                                  >
                                    <td className="px-4 py-3 font-mono text-slate-400 text-[11px]">
                                      {row.rowNumber}
                                    </td>
                                    <td className="px-4 py-3 font-bold text-slate-900 uppercase">
                                      {row.normalized?.name || (row as any)?.name || '<Tiada Nama>'}
                                      <span className="block text-[10px] font-normal text-slate-400">
                                        Jantina: {row.normalized?.gender || (row as any)?.gender || '-'} | Taraf: {row.normalized?.employmentStatus || (row as any)?.employmentStatus || 'Tetap'}
                                      </span>
                                    </td>
                                    <td className="px-4 py-3 font-mono text-slate-600 text-[11px]">
                                      <div>{row.normalized?.staffFileNo || (row as any)?.staffFileNo || '-'}</div>
                                      <div className="text-slate-400 text-[10px]">
                                        {(row.normalized?.ic || (row as any)?.maskedIc || (row as any)?.ic) ? `••••${String(row.normalized?.ic || (row as any)?.maskedIc || (row as any)?.ic).slice(-4)}` : '-'}
                                      </div>
                                    </td>
                                    <td className="px-4 py-3 text-slate-700">
                                      <span className="font-bold">{row.normalized?.grade || (row as any)?.grade || '-'}</span>
                                      <span className="block text-[10px] text-slate-400">
                                        {row.normalized?.position || (row as any)?.position || '-'}
                                      </span>
                                    </td>
                                    <td className="px-4 py-3 text-slate-700 text-[11px]">
                                      <div>Major: <span className="font-bold">{row.normalized?.majorOption || (row as any)?.majorOption || '-'}</span></div>
                                      <div className="text-slate-400 text-[10px]">Minor: {row.normalized?.minorOption || (row as any)?.minorOption || '-'}</div>
                                    </td>
                                    <td className="px-4 py-3 text-slate-600 text-[11px]">
                                      <div className="font-mono text-[10px] text-blue-700">{row.normalized?.email || (row as any)?.email || '-'}</div>
                                      <div className="text-slate-400 text-[10px]">{row.normalized?.phone || (row as any)?.phone || '-'}</div>
                                    </td>
                                    <td className="px-4 py-3">
                                      <span
                                        className={`inline-block px-2.5 py-1 rounded-md text-[9px] font-black uppercase border ${
                                          row.status === 'NEW'
                                            ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                                            : row.status === 'MATCHED'
                                            ? 'bg-blue-100 border-blue-300 text-blue-800'
                                            : row.status === 'UPDATE'
                                            ? 'bg-amber-100 border-amber-300 text-amber-800'
                                            : row.status === 'CONFLICT'
                                            ? 'bg-rose-100 border-rose-300 text-rose-800'
                                            : row.status === 'DUPLICATE'
                                            ? 'bg-purple-100 border-purple-300 text-purple-800'
                                            : 'bg-slate-100 border-slate-300 text-slate-600'
                                        }`}
                                      >
                                        {row.status}
                                      </span>
                                    </td>
                                    <td className="px-4 py-3 text-[11px] text-slate-500 max-w-xs">
                                      <p className="leading-snug">{row.matchReason}</p>
                                      {row.diffs && row.diffs.length > 0 && (
                                        <div className="mt-1 text-[10px] text-amber-700 bg-amber-50 p-1.5 rounded border border-amber-200">
                                          <strong>Perubahan:</strong> {row.diffs.join('; ')}
                                        </div>
                                      )}
                                      {row.conflicts && row.conflicts.length > 0 && (
                                        <div className="mt-1 text-[10px] text-rose-700 bg-rose-50 p-1.5 rounded border border-rose-200">
                                          <strong>Konflik:</strong> {row.conflicts.join('; ')}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Pre-Commit Safety Bar & Actions */}
                        <div className="bg-slate-900 text-white p-6 rounded-3xl flex flex-col md:flex-row items-center justify-between gap-4 shadow-xl">
                          <div className="space-y-1">
                            <span className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                              <ShieldCheck size={16} />
                              Pintu Kawalan Kelulusan (Approval Gate Ready)
                            </span>
                            <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
                              Tiada sebarang data ditulis ke dalam pangkalan data SSOT semasa peringkat pra-tonton. Sila semak semua maklumat di atas sebelum membuka tetingkap pengesahan komit.
                            </p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={handleGuruReset}
                              disabled={isCommittingGuru}
                              className="px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 font-extrabold text-xs uppercase transition-all"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={handleOpenGuruCommitModal}
                              disabled={guruImportLoading || isCommittingGuru}
                              className="px-6 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-500 text-slate-950 font-black text-xs uppercase tracking-wide transition-all shadow-lg flex items-center gap-2 cursor-pointer"
                            >
                              <CheckCircle2 size={16} />
                              Sahkan & Komit Data Guru ke SSOT
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* MODE 2: DIRECT APDM STUDENT EXCEL (.XLSX) IMPORT & 6YO GATE */}
                {importMode === 'apdm_student' && (
                  <div className="space-y-8">
                    {/* Input Controls Card */}
                    <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 space-y-6">
                      <div className="flex items-start gap-4">
                        <div className="p-3 bg-indigo-100 text-indigo-800 rounded-2xl">
                          <GraduationCap size={24} />
                        </div>
                        <div className="flex-1">
                          <h4 className="text-sm font-black uppercase text-slate-900 tracking-wide">
                            Import Data APDM Murid (Format Rasmi .xlsx)
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Penyelarasan automatik dari fail APDM KPM ({activeSchoolCode}) ke dalam Pangkalan Data iSEPADU Core secara selamat tanpa menjejaskan data akademik sedia ada.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <div className="p-6 bg-white border-2 border-dashed border-indigo-200 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center shrink-0">
                              <UploadCloud size={24} />
                            </div>
                            <div>
                              <label className="text-xs font-black uppercase text-slate-800 cursor-pointer hover:text-indigo-600">
                                {apdmFileName ? `Fail Dipilih: ${apdmFileName}` : 'Klik untuk Pilih Fail APDM Excel (.xlsx / .xls)'}
                                <input
                                  type="file"
                                  accept=".xlsx,.xls"
                                  onChange={handleApdmFileUpload}
                                  className="hidden"
                                />
                              </label>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                Format disokong: Fail APDM Keseluruhan Murid rasmi KPM (61 lajur data biografi, kebajikan & penjaga).
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-3">
                            {apdmFileBase64 && (
                              <button
                                type="button"
                                onClick={handleApdmReset}
                                className="text-xs font-bold text-slate-500 hover:text-slate-800 underline transition-colors px-2 py-1"
                              >
                                Set Semula
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleApdmPreview}
                              disabled={apdmLoading || !apdmFileBase64}
                              className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-extrabold text-xs uppercase px-6 py-3 rounded-2xl transition-all shadow-md flex items-center gap-2 cursor-pointer"
                            >
                              {apdmLoading ? (
                                <>
                                  <RefreshCw size={14} className="animate-spin" />
                                  Menganalisis APDM...
                                </>
                              ) : (
                                <>
                                  <Sparkles size={14} />
                                  Jana Pra-tonton APDM Murid
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* In-View APDM Error Banner */}
                    {apdmError && (
                      <div className="p-5 bg-rose-50 border border-rose-200 rounded-3xl text-rose-800 text-xs flex items-start justify-between gap-3 shadow-sm">
                        <div className="flex items-start gap-3">
                          <AlertCircle size={20} className="text-rose-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-extrabold text-sm block">Ralat Capaian / Muat Naik APDM:</span>
                            <p className="mt-1 leading-relaxed">{apdmError}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setApdmError(null)}
                          className="text-rose-400 hover:text-rose-700 p-1"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}

                    {/* In-View Commit Error Banner */}
                    {apdmCommitError && (
                      <div className="p-6 bg-rose-50 border-2 border-rose-300 rounded-3xl text-rose-900 shadow-md flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <AlertTriangle size={24} className="text-rose-600 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <h4 className="font-black text-sm uppercase tracking-wide text-rose-950">
                                {apdmCommitError.title}
                              </h4>
                              <span className="text-[9px] font-black uppercase bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full">
                                Fail-Closed (Tiada Penulisan Data)
                              </span>
                            </div>
                            <p className="text-xs text-rose-800 leading-relaxed font-medium">
                              {apdmCommitError.message}
                            </p>
                            {apdmCommitError.details && (
                              <p className="text-[11px] font-mono text-rose-700 bg-rose-100 p-2 rounded-xl mt-1.5 border border-rose-200">
                                {apdmCommitError.details}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setApdmCommitError(null)}
                          className="text-rose-400 hover:text-rose-700 p-1"
                        >
                          <X size={18} />
                        </button>
                      </div>
                    )}

                    {/* Persistent Commit Success Panel */}
                    {apdmCommitSuccess && (
                      <div className="p-6 bg-emerald-50 border border-emerald-300 rounded-3xl text-emerald-950 flex flex-col md:flex-row items-center justify-between gap-4 shadow-md">
                        <div className="flex items-center gap-4">
                          <div className="p-2.5 bg-emerald-100 rounded-2xl text-emerald-700 shrink-0">
                            <CheckCircle2 size={32} />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="font-black text-base uppercase text-emerald-950">
                                Data Murid APDM Berjaya Dikomit ke SSOT!
                              </h4>
                              <span className="text-[10px] font-black uppercase bg-emerald-200 text-emerald-900 px-2.5 py-0.5 rounded-full">
                                Selesai
                              </span>
                            </div>
                            <p className="text-xs text-emerald-800 mt-1">
                              Sebanyak <strong>{apdmCommitSuccess.committedCount} rekod murid</strong> telah selamat diselaraskan ke dalam Pangkalan Data iSEPADU Core. Semua data penilaian akademik dan kokurikulum sedia ada kekal terpelihara tanpa sebarang kehilangan.
                            </p>
                            <span className="text-[10px] font-mono text-emerald-700 block mt-1">
                              ID Sesi: {apdmCommitSuccess.sessionId} • Sasaran: {apdmCommitSuccess.target}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setApdmCommitSuccess(null)}
                          className="px-4 py-2 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-black uppercase rounded-xl transition-all shadow-sm"
                        >
                          Tutup
                        </button>
                      </div>
                    )}

                    {/* PREVIEW CONTENT */}
                    {apdmPreviewResponse && (
                      <div className="space-y-8">
                        {/* Summary Metrics */}
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
                          <div className="bg-slate-900 text-white p-4 rounded-2xl shadow-sm">
                            <span className="block text-[9px] font-black uppercase text-slate-400 tracking-wider">Jumlah Rekod</span>
                            <span className="text-2xl font-black mt-1 block font-mono">{apdmPreviewResponse.totalRows || apdmPreviewResponse.summary.totalSourceRows}</span>
                            <span className="text-[10px] text-slate-400">APDM Baris</span>
                          </div>

                          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 p-4 rounded-2xl shadow-sm">
                            <span className="block text-[9px] font-black uppercase text-emerald-600 tracking-wider">Murid Baharu</span>
                            <span className="text-2xl font-black mt-1 block font-mono text-emerald-700">{apdmPreviewResponse.summary.new}</span>
                            <span className="text-[10px] text-emerald-600">Daftar Pertama</span>
                          </div>

                          <div className="bg-blue-50 border border-blue-200 text-blue-900 p-4 rounded-2xl shadow-sm">
                            <span className="block text-[9px] font-black uppercase text-blue-600 tracking-wider">Padanan Penuh</span>
                            <span className="text-2xl font-black mt-1 block font-mono text-blue-700">{apdmPreviewResponse.summary.matched}</span>
                            <span className="text-[10px] text-blue-600">Sudah Wujud</span>
                          </div>

                          <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-2xl shadow-sm">
                            <span className="block text-[9px] font-black uppercase text-amber-600 tracking-wider">Kemas Kini</span>
                            <span className="text-2xl font-black mt-1 block font-mono text-amber-700">{apdmPreviewResponse.summary.update}</span>
                            <span className="text-[10px] text-amber-600">Gabung Medan</span>
                          </div>

                          <div className="bg-indigo-50 border border-indigo-200 text-indigo-900 p-4 rounded-2xl shadow-sm">
                            <span className="block text-[9px] font-black uppercase text-indigo-600 tracking-wider">Murid 6 Tahun</span>
                            <span className="text-2xl font-black mt-1 block font-mono text-indigo-700">{apdmPreviewResponse.summary.sixYearsOldCount}</span>
                            <span className="text-[10px] text-indigo-600">Lahir 2020 (Gate)</span>
                          </div>

                          <div className="bg-purple-50 border border-purple-200 text-purple-900 p-4 rounded-2xl shadow-sm">
                            <span className="block text-[9px] font-black uppercase text-purple-600 tracking-wider">Prasekolah</span>
                            <span className="text-2xl font-black mt-1 block font-mono text-purple-700">{apdmPreviewResponse.summary.preschoolCount}</span>
                            <span className="text-[10px] text-purple-600">Umur 4 - 6</span>
                          </div>

                          <div className="bg-teal-50 border border-teal-200 text-teal-900 p-4 rounded-2xl shadow-sm">
                            <span className="block text-[9px] font-black uppercase text-teal-600 tracking-wider">Tahun 1 - 6</span>
                            <span className="text-2xl font-black mt-1 block font-mono text-teal-700">{apdmPreviewResponse.summary.primaryCount}</span>
                            <span className="text-[10px] text-teal-600">Aliran Perdana</span>
                          </div>
                        </div>

                        {/* ======================================================== */}
                        {/* DEDICATED 6-YEAR-OLD CHECKBOX GATE (LAHIR 2020) */}
                        {/* ======================================================== */}
                        {apdmPreviewResponse.sixYearsOldStudents && apdmPreviewResponse.sixYearsOldStudents.length > 0 && (
                          <div className="p-6 bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 rounded-3xl space-y-4 shadow-sm">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-amber-200 pb-4">
                              <div className="flex items-start gap-3">
                                <div className="p-2.5 bg-amber-500 text-white rounded-2xl shadow-sm">
                                  <AlertCircle size={22} />
                                </div>
                                <div>
                                  <h4 className="text-sm font-black uppercase text-amber-950 tracking-wide flex items-center gap-2">
                                    Pintu Kawalan: Penempatan Murid Berumur 6 Tahun (Lahir 2020)
                                    <span className="bg-amber-200 text-amber-900 text-[10px] px-2 py-0.5 rounded-full font-black">
                                      {apdmPreviewResponse.sixYearsOldStudents.length} Murid
                                    </span>
                                  </h4>
                                  <p className="text-xs text-amber-800 mt-1 max-w-2xl leading-relaxed">
                                    Mengikut dasar KPM, murid lahir tahun 2020 (berumur 6 tahun pada sesi 2026) secara lalai ditempatkan di <strong>PRASEKOLAH</strong>. Tandakan kotak semak <strong>[✓] Naik ke Tahun 1</strong> sekiranya murid telah diluluskan untuk mendaftar terus ke Tahun Satu.
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleSelectAllSixYearOld(true)}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black uppercase rounded-xl shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
                                >
                                  <CheckSquare size={13} />
                                  Pilih Semua Naik Tahun 1
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSelectAllSixYearOld(false)}
                                  className="px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-black uppercase rounded-xl shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
                                >
                                  <Square size={13} />
                                  Nyahpilih Semua (Kekal Pra)
                                </button>
                              </div>
                            </div>

                            <div className="overflow-x-auto rounded-2xl border border-amber-200 bg-white shadow-sm">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="bg-amber-100/70 text-amber-900 text-[10px] font-black uppercase tracking-wider border-b border-amber-200">
                                    <th className="px-4 py-3 text-center w-28">Tindakan Kelulusan</th>
                                    <th className="px-4 py-3">Nama Murid (Klik untuk Profil)</th>
                                    <th className="px-4 py-3">No. Pengenalan (MyKid)</th>
                                    <th className="px-4 py-3">Jantina</th>
                                    <th className="px-4 py-3">Tarikh Lahir</th>
                                    <th className="px-4 py-3">Penempatan Semasa</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-amber-100 font-bold text-slate-800">
                                  {apdmPreviewResponse.sixYearsOldStudents.map((st) => {
                                    const isPromoted = !!sixYearOldPromotionMap[st.rowId];
                                    return (
                                      <tr key={st.rowId} className="hover:bg-amber-50/50 transition-colors">
                                        <td className="px-4 py-3 text-center">
                                          <label className="inline-flex items-center gap-1.5 cursor-pointer bg-slate-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-xl border border-slate-200 transition-colors">
                                            <input
                                              type="checkbox"
                                              checked={isPromoted}
                                              onChange={() => handleToggleSixYearOld(st.rowId)}
                                              className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                                            />
                                            <span className={`text-[10px] font-black uppercase ${isPromoted ? 'text-emerald-700' : 'text-slate-600'}`}>
                                              {isPromoted ? 'Naik Thn 1' : 'Kekal Pra'}
                                            </span>
                                          </label>
                                        </td>
                                        <td className="px-4 py-3">
                                          <button
                                            type="button"
                                            onClick={() => setActiveProfileStudentId(st.proposedId || st.existingId || st.icNumber)}
                                            className="text-left font-extrabold text-slate-900 hover:text-indigo-600 hover:underline uppercase transition-colors cursor-pointer flex items-center gap-1.5"
                                          >
                                            <span>{st.name}</span>
                                            <span className="text-[10px] text-indigo-500 font-normal">📋</span>
                                          </button>
                                        </td>
                                        <td className="px-4 py-3 font-mono text-slate-600">{st.maskedIc || st.icNumber}</td>
                                        <td className="px-4 py-3">{st.gender === 'P' ? 'Perempuan' : 'Lelaki'}</td>
                                        <td className="px-4 py-3 font-mono text-slate-600">{st.birthDate}</td>
                                        <td className="px-4 py-3">
                                          {isPromoted ? (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-300">
                                              <CheckCircle2 size={12} /> TAHUN 1 (Dinaikkan)
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                                              PRASEKOLAH (Laluan Biasa)
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        {/* Full Staged Rows Table */}
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                              Pratonton Keseluruhan Murid ({apdmPreviewResponse.rows.length} Rekod)
                            </h4>
                            <span className="text-[11px] text-slate-400 italic">
                              * Klik pada nama murid untuk memaparkan Kad Kecemasan dan Profil Lengkap.
                            </span>
                          </div>

                          <div className="overflow-x-auto rounded-2xl border border-slate-200 max-h-96 shadow-sm">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="sticky top-0 bg-slate-100 z-10">
                                <tr className="text-slate-500 text-[10px] font-black uppercase tracking-wider border-b border-slate-200">
                                  <th className="px-4 py-3 text-center w-12">Bil</th>
                                  <th className="px-4 py-3">Nama Murid</th>
                                  <th className="px-4 py-3">No. Pengenalan</th>
                                  <th className="px-4 py-3">Umur</th>
                                  <th className="px-4 py-3">Cadangan Kelas SSOT</th>
                                  <th className="px-4 py-3">Penjaga 1 & Telefon</th>
                                  <th className="px-4 py-3 text-right">Status Rekod</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 font-bold text-slate-800">
                                {apdmPreviewResponse.rows.map((r, idx) => {
                                  const isPromoted = r.isSixYearsOld && sixYearOldPromotionMap[r.rowId];
                                  const effectiveClass = r.isSixYearsOld ? (isPromoted ? 'TAHUN 1' : 'PRASEKOLAH') : r.suggestedClass;

                                  return (
                                    <tr key={r.rowId} className="hover:bg-slate-50/70 transition-colors">
                                      <td className="px-4 py-3 text-center text-slate-400 font-mono text-[11px]">{idx + 1}</td>
                                      <td className="px-4 py-3">
                                        <button
                                          type="button"
                                          onClick={() => setActiveProfileStudentId(r.proposedId || r.existingId || r.icNumber)}
                                          className="text-left font-extrabold text-slate-900 hover:text-indigo-600 hover:underline uppercase transition-colors cursor-pointer flex items-center gap-1.5"
                                          title="Buka Kad Profil & Maklumat Kecemasan"
                                        >
                                          <span>{r.name}</span>
                                          <span className="text-[10px] text-indigo-500 font-normal">📋</span>
                                        </button>
                                      </td>
                                      <td className="px-4 py-3 font-mono text-slate-600">{r.maskedIc || r.icNumber}</td>
                                      <td className="px-4 py-3">
                                        <span className="font-mono">{r.age} thn</span>{' '}
                                        <span className="text-[10px] text-slate-400">({r.birthYear})</span>
                                      </td>
                                      <td className="px-4 py-3">
                                        <span className="font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-100">
                                          {effectiveClass}
                                        </span>
                                      </td>
                                      <td className="px-4 py-3">
                                        <span className="block truncate max-w-xs">{r.guardian1?.name || '-'}</span>
                                        {r.guardian1?.mobilePhone && (
                                          <span className="text-[10px] font-mono text-slate-400 block">{r.guardian1.mobilePhone}</span>
                                        )}
                                      </td>
                                      <td className="px-4 py-3 text-right">
                                        {r.status === 'NEW' && (
                                          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-100 text-emerald-800">
                                            Baharu
                                          </span>
                                        )}
                                        {r.status === 'MATCHED' && (
                                          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-blue-100 text-blue-800">
                                            Padanan
                                          </span>
                                        )}
                                        {r.status === 'UPDATE' && (
                                          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-100 text-amber-800">
                                            Kemas Kini
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Approval Gate Commit Bar */}
                        <div className="p-6 bg-slate-900 rounded-3xl text-white flex flex-col md:flex-row items-center justify-between gap-4 shadow-xl">
                          <div>
                            <span className="text-xs font-black uppercase tracking-wider text-emerald-400 block mb-1">
                              Pintu Kawalan Kelulusan Sedia (Approval Gate Ready)
                            </span>
                            <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
                              Tiada sebarang data ditulis ke dalam pangkalan data SSOT semasa peringkat pra-tonton. Sila sahkan pecahan murid sebelum memulakan komit rasmi.
                            </p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={handleApdmReset}
                              disabled={isCommittingApdm}
                              className="px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 font-extrabold text-xs uppercase transition-all"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={handleOpenApdmCommitModal}
                              disabled={apdmLoading || isCommittingApdm}
                              className="px-6 py-3 rounded-2xl bg-indigo-500 hover:bg-indigo-600 disabled:bg-slate-700 disabled:text-slate-500 text-white font-black text-xs uppercase tracking-wide transition-all shadow-lg flex items-center gap-2 cursor-pointer"
                            >
                              <CheckCircle2 size={16} />
                              Sahkan & Komit Data Murid ke SSOT
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* MODE 2: INCREMENTAL DATA STORE (IDS) MANUAL / STUDENT TEXT */}
                {importMode === 'ids_text' && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                    {/* Pasting area */}
                    <div className="lg:col-span-1 space-y-6">
                      <div>
                        <label className="block text-xs font-black uppercase text-slate-400 mb-2">Jenis Entiti Import</label>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => { setImportType('student'); setIdsPreview([]); }}
                            className={`flex-1 py-2 rounded-xl text-xs font-black uppercase transition-all border ${importType === 'student' ? 'bg-slate-900 border-slate-900 text-white shadow-lg' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}
                          >
                            Profil Murid Master
                          </button>
                          <button
                            type="button"
                            onClick={() => { setImportType('personnel'); setIdsPreview([]); }}
                            className={`flex-1 py-2 rounded-xl text-xs font-black uppercase transition-all border ${importType === 'personnel' ? 'bg-slate-900 border-slate-900 text-white shadow-lg' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}
                          >
                            Direktori Guru
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-black uppercase text-slate-400 mb-2">
                          Format Medan Berasingan Koma (CSV) / Tab
                        </label>
                        <span className="block text-[10px] text-slate-400 italic mb-2 leading-relaxed">
                          {importType === 'student' 
                            ? 'Sila susun: IDMurid, Nama Murid, Jantina(L/P), Kaum' 
                            : 'Sila susun: Nama Guru, No_KP, Jantina(L/P), Emel_DELIMa, Telefon, Status_Kerja, Status_Mengajar'}
                        </span>
                        <textarea
                          rows={10}
                          value={pasteData}
                          onChange={(e) => setPasteData(e.target.value)}
                          placeholder={importType === 'student' 
                            ? 'S001, MUHAMMAD AMIR, L, Melayu\nS002, SITI SARAH, P, Melayu' 
                            : 'HALIM BIN MAT, 850101035543, L, halim@moe.edu.my, 0123456789, Tetap, Aktif'}
                          className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 font-mono text-xs focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <button
                        onClick={handleIdsPreview}
                        className="w-full bg-slate-950 hover:bg-slate-900 text-white font-extrabold text-xs uppercase py-3 rounded-xl transition-all"
                      >
                        Jana Pratonton Konflik & IDS
                      </button>
                    </div>

                    {/* IDS Summary & Interactive Preview Grid */}
                    <div className="lg:col-span-2 space-y-6">
                      {idsPreview.length > 0 && (
                        <>
                          {/* IDS Dashboard Stats */}
                          <div className="grid grid-cols-4 gap-4">
                            <div className="bg-emerald-50 text-emerald-800 p-4 rounded-2xl border border-emerald-100">
                              <span className="block text-[9px] font-black uppercase tracking-wider">Baharu (Insert)</span>
                              <span className="text-2xl font-black">{idsSummary.insert}</span>
                            </div>
                            <div className="bg-blue-50 text-blue-800 p-4 rounded-2xl border border-blue-100">
                              <span className="block text-[9px] font-black uppercase tracking-wider">Isi Medan Kosong</span>
                              <span className="text-2xl font-black">{idsSummary.fill}</span>
                            </div>
                            <div className="bg-rose-50 text-rose-800 p-4 rounded-2xl border border-rose-100 animate-pulse">
                              <span className="block text-[9px] font-black uppercase tracking-wider">Konflik Nilai</span>
                              <span className="text-2xl font-black text-rose-600">{idsSummary.conflict}</span>
                            </div>
                            <div className="bg-slate-100 text-slate-800 p-4 rounded-2xl border border-slate-200">
                              <span className="block text-[9px] font-black uppercase tracking-wider">Langkau (Skip)</span>
                              <span className="text-2xl font-black">{idsSummary.skip}</span>
                            </div>
                          </div>

                          {/* Interactive Preview List */}
                          <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-80 overflow-y-auto">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
                                  <th className="px-6 py-3">ID / IC</th>
                                  <th className="px-6 py-3">Nama Maklumat</th>
                                  <th className="px-6 py-3">Resolusi IDS</th>
                                  <th className="px-6 py-3">Keterangan Konflik</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
                                {idsPreview.map((row, i) => (
                                  <tr key={i} className={`hover:bg-slate-50/50 transition-colors ${row.status === 'CONFLICT' ? 'bg-rose-50/30' : ''}`}>
                                    <td className="px-6 py-3 font-mono text-slate-500 text-[11px]">{row.key}</td>
                                    <td className="px-6 py-3 text-slate-900 uppercase">{row.data?.name || '-'}</td>
                                    <td className="px-6 py-3">
                                      <span className={`text-[8.5px] font-black uppercase px-2 py-0.5 rounded-md border ${
                                        row.status === 'INSERT' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' :
                                        row.status === 'FILL_EMPTY' ? 'bg-blue-50 border-blue-200 text-blue-700' :
                                        row.status === 'CONFLICT' ? 'bg-rose-100 border-rose-300 text-rose-700 font-extrabold' :
                                        'bg-slate-100 border-slate-200 text-slate-500'
                                      }`}>
                                        {row.action}
                                      </span>
                                    </td>
                                    <td className="px-6 py-3 text-[11px] font-medium text-slate-500">{row.details}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <div className="flex justify-end gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                            <p className="text-[11px] font-medium text-slate-500 self-center max-w-sm mr-auto italic">
                              * Hanya rekod 'Kemasukan Baharu' dan 'Isi Medan Kosong' sahaja yang akan digabungkan ke dalam pangkalan data.
                            </p>
                            <button
                              onClick={commitIdsImport}
                              className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase px-6 py-3 rounded-xl transition-all shadow-md cursor-pointer"
                            >
                              Laksanakan Import IDS
                            </button>
                          </div>
                        </>
                      )}

                      {idsPreview.length === 0 && (
                        <div className="flex flex-col items-center justify-center py-20 text-slate-400 border border-dashed border-slate-200 rounded-3xl bg-slate-50/50">
                          <Clipboard size={44} className="mb-4 opacity-20" />
                          <p className="font-bold text-sm italic">Jana pratonton untuk melihat visualisasi perbandingan data SSOT.</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 8: IMPORT HISTORY & ROLLBACK */}
            {/* ======================================================== */}
            {activeSubTab === 'history' && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md space-y-8">
                <div>
                  <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                    Sejarah Sesi Import & Reversibiliti (IDS Rollback)
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Semua sesi import pintar disimpan secara transactional. Anda boleh memulihkan (rollback) mana-mana sesi import aktif untuk membalikkan keadaan pangkalan data tanpa kehilangan data sessional lain.
                  </p>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
                        <th className="px-6 py-4">ID Sesi</th>
                        <th className="px-6 py-4">Waktu Import</th>
                        <th className="px-6 py-4">Jenis Entiti</th>
                        <th className="px-6 py-4">Ringkasan IDS</th>
                        <th className="px-6 py-4">Pengendali</th>
                        <th className="px-6 py-4">Status Sesi</th>
                        <th className="px-6 py-4 text-right">Tindakan Pengunduran</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
                      {importSessions.map(sess => (
                        <tr key={sess.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-4 font-mono text-slate-600">{sess.id}</td>
                          <td className="px-6 py-4 font-mono text-slate-500 font-normal">
                            {new Date(sess.timestamp).toLocaleString('ms-MY')}
                          </td>
                          <td className="px-6 py-4">
                            <span className="uppercase text-blue-600 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 text-[10px] font-black">
                              {sess.importType === 'personnel' ? 'Direktori Guru' : 'Profil Murid Master'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap gap-1 text-[10px]">
                              {sess.summary?.insert !== undefined && (
                                <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">+{sess.summary.insert} Kemasukan</span>
                              )}
                              {sess.summary?.fill !== undefined && (
                                <span className="text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">~{sess.summary.fill} Pengisian</span>
                              )}
                              {(sess.summary as any)?.new !== undefined && (
                                <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">+{(sess.summary as any).new} Baharu</span>
                              )}
                              {(sess.summary as any)?.update !== undefined && (sess.summary as any).update > 0 && (
                                <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">~{(sess.summary as any).update} Kemaskini</span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4 text-slate-800">{sess.actorName}</td>
                          <td className="px-6 py-4">
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-lg ${
                              sess.status === 'active' 
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                                : 'bg-slate-100 text-slate-400 border border-slate-200 line-through'
                            }`}>
                              {sess.status === 'active' ? 'AKTIF (REVERSIBLE)' : 'Telah Di-Rollback'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            {sess.status === 'active' ? (
                              <button
                                onClick={() => rollbackImportSession(sess.id)}
                                className="bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-[10px] uppercase px-3 py-1.5 rounded-lg transition-all shadow-sm"
                              >
                                Lakukan Rollback
                              </button>
                            ) : (
                              <span className="text-slate-400 italic font-medium">Batal Kekal</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {importSessions.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-16 text-center text-slate-400 italic font-semibold">
                            Tiada sejarah import ditemui dalam log sesi.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* SUB-TAB 9: AUDIT TRAIL LOGS */}
            {/* ======================================================== */}
            {activeSubTab === 'audit' && (
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md space-y-8">
                <div>
                  <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-800">
                    Log Audit Pangkalan Data & Pematuhan Urus Tadbir
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Log terperinci yang mencatatkan segala operasi pendaftaran, pengubahsuaian, pelepasan override, pemadam, dan rollback data induk bagi iSEPADU AI.
                  </p>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-400 text-[10px] font-black uppercase tracking-wider border-b border-slate-100">
                        <th className="px-6 py-4">Waktu</th>
                        <th className="px-6 py-4">Pengendali</th>
                        <th className="px-6 py-4">Kategori Modul</th>
                        <th className="px-6 py-4">Operasi</th>
                        <th className="px-6 py-4">Deskripsi Aktiviti</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-bold text-slate-700">
                      {auditTrail.map(log => {
                        const moduleLabel = 
                          log.layer === 1 ? 'Direktori Guru' :
                          log.layer === 2 ? 'Tadbir Urus' :
                          log.layer === 3 ? 'Pengurusan Kelas' :
                          log.layer === 4 ? 'Tugas Mengajar' :
                          log.layer === 5 ? 'Data Murid' : 'Sesi Import / Rollback';

                        const moduleColor = 
                          log.layer === 1 ? 'bg-cyan-50 text-cyan-700 border-cyan-100' :
                          log.layer === 2 ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                          log.layer === 3 ? 'bg-amber-50 text-amber-700 border-amber-100' :
                          log.layer === 4 ? 'bg-purple-50 text-purple-700 border-purple-100' :
                          log.layer === 5 ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                          'bg-rose-50 text-rose-700 border-rose-100';

                        const actionColor = 
                          log.action_type === 'CREATE' ? 'text-emerald-600 bg-emerald-50/50' :
                          log.action_type === 'UPDATE' ? 'text-blue-600 bg-blue-50/50' :
                          log.action_type === 'DELETE' ? 'text-rose-600 bg-rose-50/50' :
                          log.action_type === 'AUTHORIZE' ? 'text-amber-600 bg-amber-50/50 font-extrabold' :
                          'text-slate-600 bg-slate-100';

                        return (
                          <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-6 py-4 font-mono text-slate-500 font-normal">
                              {new Date(log.timestamp).toLocaleString('ms-MY')}
                            </td>
                            <td className="px-6 py-4 text-slate-800">{log.actor_name}</td>
                            <td className="px-6 py-4">
                              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-md border ${moduleColor}`}>
                                {moduleLabel}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`text-[8.5px] font-black uppercase px-2 py-0.5 rounded-md border ${actionColor}`}>
                                {log.action_type}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-slate-900 leading-relaxed max-w-md font-medium text-[11px]">
                              {typeof log.details === 'object' && log.details !== null
                                ? JSON.stringify(log.details)
                                : String(log.details || '')}
                            </td>
                          </tr>
                        );
                      })}
                      {auditTrail.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-16 text-center text-slate-400 italic font-semibold">
                            Tiada rekod log audit ditemui dalam pangkalan data.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>

      {/* ======================================================== */}
      {/* DIALOG MODALS */}
      {/* ======================================================== */}

      {/* ON-DEMAND VISITOR PASS MODAL (PPD / JPN / NAZIR) */}
      {showVisitorPassModal && isGuruBesarOrAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-slate-800">
                <Key size={18} className="text-amber-600" />
                <h3 className="text-sm font-black uppercase tracking-wider">
                  Pengurusan Pas Pelawat Sementara (PPD / JPN / Nazir)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowVisitorPassModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="Tutup"
              >
                <X size={18} />
              </button>
            </div>
            <VisitorPassGeneratorCard
              currentUser={currentUser}
              schoolCode={activeSchoolCode}
              schoolName={schoolConfig?.schoolName || schoolSettings?.schoolName}
            />
          </div>
        </div>
      )}

      {/* MODAL 0: APPLICATION-NATIVE GURU COMMIT CONFIRMATION MODAL */}
      {showGuruCommitModal && guruPreviewResponse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-xl w-full max-h-[92vh] overflow-y-auto shadow-2xl p-6 sm:p-8 space-y-6">
            {/* Header */}
            <div className="flex justify-between items-start border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block">
                  Pintu Kawalan Kelulusan Rasmi (Approval Gate)
                </span>
                <h3 className="text-lg font-black uppercase text-slate-900 tracking-tight">
                  Pengesahan Komit Guru ke iSEPADU Core
                </h3>
              </div>
              <button
                type="button"
                disabled={isCommittingGuru}
                onClick={() => setShowGuruCommitModal(false)}
                className="text-slate-400 hover:text-slate-600 disabled:opacity-40 p-1 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>

            {/* School & Target Database SSOT Card */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <span className="text-[10px] font-black text-slate-400 uppercase block">Institusi Pendidikan</span>
                  <span className="text-xs font-black text-slate-900">{displaySchoolName}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-black text-slate-400 uppercase block">Kod &amp; Sesi</span>
                  <span className="text-xs font-mono font-bold text-slate-700">{activeSchoolCode} (Sesi {selectedAcademicYear || '2026'})</span>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                  Sasaran Pangkalan Data SSOT:
                </span>
                <div className="bg-white p-3 rounded-xl border border-slate-200 text-xs font-mono space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-sans font-bold">Sasaran:</span>
                    <span className="font-black text-emerald-700">iSEPADU CORE (Unified SSOT)</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400 font-sans">GCP Project:</span>
                    <span className="text-slate-800">gen-lang-client-0384285333</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400 font-sans">Database ID:</span>
                    <span className="text-slate-800">ai-studio-9da55e18-8b12-4090-9356-16a74f3c27e2</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400 font-sans">Koleksi:</span>
                    <span className="text-slate-800">personnel (SSOT) & teachers (Mirror)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Breakdown Table */}
            <div className="space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
                Ringkasan Rekod Yang Bakal Ditulis
              </span>
              <div className="border border-slate-200 rounded-2xl overflow-hidden text-xs">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-100 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Kategori Status</th>
                      <th className="px-4 py-2.5 text-right">Bilangan</th>
                      <th className="px-4 py-2.5 text-right">Tindakan SSOT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-bold">
                    <tr className="bg-emerald-50/70 text-emerald-950 font-black">
                      <td className="px-4 py-2.5">SIAP UNTUK KOMIT (NEW + MATCHED + UPDATE)</td>
                      <td className="px-4 py-2.5 text-right font-black text-sm">
                        {((guruPreviewResponse?.summary?.new || 0) + (guruPreviewResponse?.summary?.matched || 0) + (guruPreviewResponse?.summary?.update || 0))}
                      </td>
                      <td className="px-4 py-2.5 text-right text-emerald-700 uppercase text-[10px]">Akan Ditulis</td>
                    </tr>
                    <tr className="text-slate-700">
                      <td className="px-4 py-2 pl-6 text-[11px]">↳ Rekod Baharu (NEW)</td>
                      <td className="px-4 py-2 text-right font-mono">{guruPreviewResponse?.summary?.new || 0}</td>
                      <td className="px-4 py-2 text-right text-emerald-600 font-normal text-[10px]">Cipta Profil</td>
                    </tr>
                    <tr className="text-slate-700">
                      <td className="px-4 py-2 pl-6 text-[11px]">↳ Padanan Lengkap (MATCHED)</td>
                      <td className="px-4 py-2 text-right font-mono">{guruPreviewResponse?.summary?.matched || 0}</td>
                      <td className="px-4 py-2 text-right text-blue-600 font-normal text-[10px]">Padan Terus</td>
                    </tr>
                    <tr className="text-slate-700">
                      <td className="px-4 py-2 pl-6 text-[11px]">↳ Kemas Kini Medan (UPDATE)</td>
                      <td className="px-4 py-2 text-right font-mono">{guruPreviewResponse?.summary?.update || 0}</td>
                      <td className="px-4 py-2 text-right text-amber-600 font-normal text-[10px]">Kemas Kini</td>
                    </tr>
                    <tr className="bg-slate-50/60 text-slate-500 text-[11px]">
                      <td className="px-4 py-2">Konflik Nilai (CONFLICT)</td>
                      <td className="px-4 py-2 text-right font-mono text-rose-600">{guruPreviewResponse?.summary?.conflict || 0}</td>
                      <td className="px-4 py-2 text-right text-slate-400 font-normal text-[10px]">Dikecualikan</td>
                    </tr>
                    <tr className="bg-slate-50/60 text-slate-500 text-[11px]">
                      <td className="px-4 py-2">Pendua Lembaran (DUPLICATE)</td>
                      <td className="px-4 py-2 text-right font-mono text-purple-600">{guruPreviewResponse?.summary?.duplicate || 0}</td>
                      <td className="px-4 py-2 text-right text-slate-400 font-normal text-[10px]">Dilangkau</td>
                    </tr>
                    <tr className="bg-slate-50/60 text-slate-500 text-[11px]">
                      <td className="px-4 py-2">Format Tidak Sah (INVALID)</td>
                      <td className="px-4 py-2 text-right font-mono text-slate-500">{guruPreviewResponse?.summary?.invalid || 0}</td>
                      <td className="px-4 py-2 text-right text-slate-400 font-normal text-[10px]">Diabaikan</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Reversibility Notice */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 flex items-start gap-3 text-xs text-blue-900">
              <ShieldCheck size={20} className="text-blue-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-extrabold block text-blue-950">Jaminan Keselamatan & Kebolehbalikan (100% Reversible):</span>
                Snapshot sandaran bagi setiap rekod akan disimpan dalam <code className="font-mono text-[10px] bg-white px-1 py-0.5 rounded">rollback_records</code> sebelum penulisan dilakukan. Anda boleh mengundur balik sesi ini pada bila-bila masa melalui menu Sejarah Import.
              </div>
            </div>

            {/* Error inside modal if commit failed */}
            {guruCommitError && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-900 text-xs flex items-start gap-3">
                <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-black block">{guruCommitError.title}</span>
                  <p className="mt-0.5 leading-relaxed">{guruCommitError.message}</p>
                </div>
              </div>
            )}

            {/* Deliberate Confirmation Checkbox */}
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={isCommittingGuru}
                  checked={guruCommitConfirmedCheckbox}
                  onChange={(e) => setGuruCommitConfirmedCheckbox(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-amber-400 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-xs font-black text-amber-950 leading-relaxed">
                  Saya telah menyemak data dan mengesahkan import ke iSEPADU Core.
                </span>
              </label>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isCommittingGuru}
                onClick={() => setShowGuruCommitModal(false)}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 font-extrabold text-xs uppercase transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!guruCommitConfirmedCheckbox || isCommittingGuru}
                onClick={handleExecuteGuruCommit}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-black text-xs uppercase tracking-wide transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                {isCommittingGuru ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    Mengkomit Data Guru ke SSOT...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} />
                    Sahkan Komit ke SSOT
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 0B: APPLICATION-NATIVE APDM STUDENT COMMIT CONFIRMATION MODAL */}
      {showApdmCommitModal && apdmPreviewResponse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-xl w-full max-h-[92vh] overflow-y-auto shadow-2xl p-6 sm:p-8 space-y-6">
            {/* Header */}
            <div className="flex justify-between items-start border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 inline-block">
                  Pintu Kawalan Kelulusan Rasmi (APDM Approval Gate)
                </span>
                <h3 className="text-lg font-black uppercase text-slate-900 tracking-tight">
                  Pengesahan Komit Data Murid APDM ke iSEPADU Core
                </h3>
              </div>
              <button
                type="button"
                disabled={isCommittingApdm}
                onClick={() => setShowApdmCommitModal(false)}
                className="text-slate-400 hover:text-slate-600 disabled:opacity-40 p-1 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>

            {/* School & Target Database SSOT Card */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <span className="text-[10px] font-black text-slate-400 uppercase block">Institusi Pendidikan</span>
                  <span className="text-xs font-black text-slate-900">{displaySchoolName}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-black text-slate-400 uppercase block">Kod &amp; Sesi</span>
                  <span className="text-xs font-mono font-bold text-slate-700">{activeSchoolCode} (Sesi {selectedAcademicYear || '2026'})</span>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                  Sasaran Pangkalan Data SSOT:
                </span>
                <div className="bg-white p-3 rounded-xl border border-slate-200 text-xs font-mono space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-sans font-bold">Sasaran:</span>
                    <span className="font-black text-indigo-700">iSEPADU CORE (Unified SSOT)</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400 font-sans">GCP Project:</span>
                    <span className="text-slate-800">gen-lang-client-0384285333</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400 font-sans">Database ID:</span>
                    <span className="text-slate-800">ai-studio-9da55e18-8b12-4090-9356-16a74f3c27e2</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400 font-sans">Koleksi Terlibat:</span>
                    <span className="text-slate-800">student_master (Induk) & students (Sesi {selectedAcademicYear || '2026'})</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Commit Breakdown Table */}
            <div className="space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                Ringkasan Tindakan Penulisan:
              </span>
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 font-bold text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2">Kategori Tindakan</th>
                      <th className="px-4 py-2 text-right">Bilangan</th>
                      <th className="px-4 py-2 text-right">Kesan Operasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold text-slate-700">
                    <tr>
                      <td className="px-4 py-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        Murid Baharu (NEW)
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold text-emerald-700">{apdmPreviewResponse.summary.new}</td>
                      <td className="px-4 py-2 text-right text-emerald-700 font-bold text-[11px]">Daftar Profil Induk & Kelas</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                        Padanan Penuh (MATCHED)
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold text-blue-700">{apdmPreviewResponse.summary.matched}</td>
                      <td className="px-4 py-2 text-right text-blue-700 font-bold text-[11px]">Sahkan Penempatan Kelas</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                        Kemas Kini Profil (UPDATE)
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold text-amber-700">{apdmPreviewResponse.summary.update}</td>
                      <td className="px-4 py-2 text-right text-amber-700 font-bold text-[11px]">Gabung Medan Baharu (Merge)</td>
                    </tr>
                    <tr className="bg-amber-50/70 font-bold">
                      <td className="px-4 py-2 text-amber-900">
                        Murid 6 Tahun Dinaikkan ke Tahun 1
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-emerald-700">
                        {Object.values(sixYearOldPromotionMap).filter(Boolean).length}
                      </td>
                      <td className="px-4 py-2 text-right text-emerald-800 text-[11px]">Didaftarkan ke Tahun 1</td>
                    </tr>
                    <tr className="bg-amber-50/30 font-bold">
                      <td className="px-4 py-2 text-amber-900">
                        Murid 6 Tahun Kekal Prasekolah
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-amber-700">
                        {(apdmPreviewResponse.summary.sixYearsOldCount || 0) - Object.values(sixYearOldPromotionMap).filter(Boolean).length}
                      </td>
                      <td className="px-4 py-2 text-right text-amber-800 text-[11px]">Dikekalkan di Prasekolah</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Non-destructive guarantee notice */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-start gap-3 text-xs text-emerald-900">
              <ShieldCheck size={20} className="text-emerald-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-extrabold block text-emerald-950">Jaminan Non-Destructive Upsert (100% Selamat):</span>
                Penulisan menggunakan mod <code className="font-mono text-[10px] bg-white px-1 py-0.5 rounded">merge: true</code> mengekalkan kunci dokumen sedia ada. Semua markah PBD, keputusan UASA, rekod keahlian Kokurikulum, dan data kebajikan sedia ada kekal terpelihara tanpa sebarang pemadaman.
              </div>
            </div>

            {/* Error inside modal if commit failed */}
            {apdmCommitError && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-900 text-xs flex items-start gap-3">
                <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-black block">{apdmCommitError.title}</span>
                  <p className="mt-0.5 leading-relaxed">{apdmCommitError.message}</p>
                </div>
              </div>
            )}

            {/* Deliberate Confirmation Checkbox */}
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={isCommittingApdm}
                  checked={apdmCommitConfirmedCheckbox}
                  onChange={(e) => setApdmCommitConfirmedCheckbox(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-amber-400 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-xs font-black text-amber-950 leading-relaxed">
                  Saya telah menyemak data APDM murid dan penempatan 6 tahun. Sahkan komit ke iSEPADU Core.
                </span>
              </label>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isCommittingApdm}
                onClick={() => setShowApdmCommitModal(false)}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 font-extrabold text-xs uppercase transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!apdmCommitConfirmedCheckbox || isCommittingApdm}
                onClick={handleExecuteApdmCommit}
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-black text-xs uppercase tracking-wide transition-all shadow-md flex items-center gap-2 cursor-pointer"
              >
                {isCommittingApdm ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    Mengkomit Data Murid ke SSOT...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} />
                    Sahkan Komit Murid ke SSOT
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: TEACHER PROFILE FORM */}
      {showTeacherModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-lg w-full max-h-[85vh] overflow-y-auto shadow-2xl p-8">
            <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
              <h4 className="text-lg font-black uppercase text-slate-800">{editingTeacher ? 'Kemas Kini Profil Guru' : 'Daftar Profil Guru Baru'}</h4>
              <button onClick={() => setShowTeacherModal(false)} className="text-slate-400 hover:text-slate-600"><X size={20} /></button>
            </div>

            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Nama Guru</label>
                  <input
                    type="text"
                    value={teacherForm.name || ''}
                    onChange={(e) => setTeacherForm({ ...teacherForm, name: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">No. KP / IC</label>
                  <input
                    type="text"
                    disabled={!!editingTeacher}
                    value={teacherForm.ic || ''}
                    onChange={(e) => setTeacherForm({ ...teacherForm, ic: e.target.value })}
                    className="w-full bg-slate-50 disabled:opacity-60 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Jantina</label>
                  <select
                    value={teacherForm.gender || 'L'}
                    onChange={(e) => setTeacherForm({ ...teacherForm, gender: e.target.value as any })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="L">Lelaki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">E-mel DELIMa</label>
                  <input
                    type="email"
                    value={teacherForm.email || ''}
                    onChange={(e) => setTeacherForm({ ...teacherForm, email: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Telefon</label>
                  <input
                    type="text"
                    value={teacherForm.phone || ''}
                    onChange={(e) => setTeacherForm({ ...teacherForm, phone: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Status Lantikan</label>
                  <select
                    value={teacherForm.employmentStatus || 'Tetap'}
                    onChange={(e) => setTeacherForm({ ...teacherForm, employmentStatus: e.target.value as any })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="Tetap">Tetap</option>
                    <option value="Kontrak">Kontrak</option>
                    <option value="Sambilan">Sambilan</option>
                  </select>
                </div>
              </div>

              {/* Peranan Guru Pemulihan Khas (PBM / PMT) */}
              <div className="border-t border-slate-100 pt-4">
                <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 cursor-pointer hover:bg-emerald-50 transition-colors">
                  <input
                    type="checkbox"
                    checked={Boolean(teacherForm.isGuruPemulihan)}
                    onChange={(e) => setTeacherForm({ ...teacherForm, isGuruPemulihan: e.target.checked })}
                    className="mt-0.5 w-4 h-4 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                  <div>
                    <div className="text-xs font-black uppercase text-emerald-900">
                      Guru Pemulihan Khas (PBM / PMT)
                    </div>
                    <p className="text-[11px] font-semibold text-emerald-700 mt-0.5 leading-snug">
                      Tandakan jika guru ini memegang jawatan Guru Pemulihan Khas. Waktu Pemulihan Bahasa Melayu (PBM) &amp; Pemulihan Matematik (PMT) dalam Jadual Waktu akan dipautkan secara automatik ke jadual peribadi guru ini.
                    </p>
                  </div>
                </label>
              </div>

              {/* Tagging / Responsibilities */}
              <div className="space-y-4 border-t border-slate-100 pt-4">
                <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Tadbir Urus & Tanggungjawab (Metadata)</span>
                
                {/* Portfolios */}
                <div>
                  <label className="block text-[9px] font-black text-slate-500 uppercase mb-1">Portofolio iSEF</label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {teacherForm.portfolios?.map(p => (
                      <span key={p} className="flex items-center gap-1 text-[9px] font-black bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md border border-blue-200">
                        {p} <X size={10} className="cursor-pointer" onClick={() => setTeacherForm({ ...teacherForm, portfolios: teacherForm.portfolios?.filter(x => x !== p) })} />
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Contoh: Kurikulum, Hal Ehwal Murid"
                      value={portfolioInput}
                      onChange={(e) => setPortfolioInput(e.target.value)}
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!portfolioInput.trim()) return;
                        setTeacherForm({ ...teacherForm, portfolios: [...(teacherForm.portfolios || []), portfolioInput.trim()] });
                        setPortfolioInput('');
                      }}
                      className="bg-slate-900 text-white font-extrabold text-[10px] px-3.5 py-1.5 rounded-xl uppercase"
                    >
                      Tambah
                    </button>
                  </div>
                </div>

                {/* Committees */}
                <div>
                  <label className="block text-[9px] font-black text-slate-500 uppercase mb-1">Panitia / Jawatankuasa</label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {teacherForm.committees?.map(p => (
                      <span key={p} className="flex items-center gap-1 text-[9px] font-black bg-amber-50 text-amber-700 px-2 py-0.5 rounded-md border border-amber-200">
                        {p} <X size={10} className="cursor-pointer" onClick={() => setTeacherForm({ ...teacherForm, committees: teacherForm.committees?.filter(x => x !== p) })} />
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Contoh: Panitia BM, JK Pentaksiran"
                      value={committeeInput}
                      onChange={(e) => setCommitteeInput(e.target.value)}
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!committeeInput.trim()) return;
                        setTeacherForm({ ...teacherForm, committees: [...(teacherForm.committees || []), committeeInput.trim()] });
                        setCommitteeInput('');
                      }}
                      className="bg-slate-900 text-white font-extrabold text-[10px] px-3.5 py-1.5 rounded-xl uppercase"
                    >
                      Tambah
                    </button>
                  </div>
                </div>
              </div>

              <button
                onClick={saveTeacher}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase py-3 rounded-xl transition-all shadow-md"
              >
                Simpan Profil Guru
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: CLASS CONFIG FORM */}
      {showClassModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-sm w-full shadow-2xl p-8">
            <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
              <h4 className="text-sm font-black uppercase text-slate-800">
                {editingClassId ? 'Kemas Kini Kelas' : 'Daftar Kelas Baharu'}
              </h4>
              <button
                onClick={() => {
                  setShowClassModal(false);
                  setEditingClassId(null);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Nama Kelas</label>
                <input
                  type="text"
                  placeholder="Contoh: TAHUN 4, 4 ASPIRASI"
                  value={classForm.name || ''}
                  onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Tahun Aliran</label>
                <select
                  value={classForm.yearGroup ?? 4}
                  onChange={(e) => {
                    const nextYg = Number(e.target.value);
                    const mysgGk = mysgGuruKelasByYear.get(nextYg);
                    setClassForm({
                      ...classForm,
                      yearGroup: nextYg,
                      classTeacherId: mysgGk?.teacherId || classForm.classTeacherId || '',
                    });
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value={0}>Prasekolah</option>
                  {[1, 2, 3, 4, 5, 6].map(v => (
                    <option key={v} value={v}>Tahun {v}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Pilih Guru Kelas
                  {mysgGuruKelasByYear.has(Number(classForm.yearGroup)) && (
                    <span className="ml-1.5 text-emerald-600 font-black">(Disyorkan dari MySG)</span>
                  )}
                </label>
                <select
                  value={classForm.classTeacherId || ''}
                  onChange={(e) => setClassForm({ ...classForm, classTeacherId: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Tiada Guru Kelas --</option>
                  {personnel.map((p, idx) => (
                    <option key={`${p.id}_cls_${idx}`} value={p.id}>{p.name} (IC: {p.ic})</option>
                  ))}
                </select>
              </div>

              <button
                onClick={saveClass}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase py-3 rounded-xl transition-all shadow-md cursor-pointer"
              >
                {editingClassId ? 'Simpan Kemas Kini Kelas' : 'Daftarkan Kelas'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: SUBJECT ALLOCATION FORM */}
      {showAllocModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-sm w-full shadow-2xl p-8">
            <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
              <h4 className="text-sm font-black uppercase text-slate-800">Agihan Tugas Mengajar</h4>
              <button onClick={() => setShowAllocModal(false)} className="text-slate-400 hover:text-slate-600"><X size={20} /></button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Pilih Guru</label>
                <select
                  value={allocationForm.teacherId || ''}
                  onChange={(e) => setAllocationForm({ ...allocationForm, teacherId: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Pilih Guru --</option>
                  {personnel.map((p, idx) => (
                    <option key={`${p.id}_alloc_${idx}`} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Pilih Kelas</label>
                <select
                  value={allocationForm.classId || ''}
                  onChange={(e) => setAllocationForm({ ...allocationForm, classId: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Pilih Kelas --</option>
                  {classes.map(c => (
                    <option key={c.id} value={c.id}>{c.name} (Tahun {c.yearGroup})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Subjek</label>
                <input
                  type="text"
                  placeholder="Contoh: MATEMATIK, BAHASA INGGERIS"
                  value={allocationForm.subjectName || ''}
                  onChange={(e) => setAllocationForm({ ...allocationForm, subjectName: e.target.value.toUpperCase() })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Siri Pertemuan / Minggu</label>
                  <input
                    type="number"
                    value={allocationForm.periodsPerWeek || 4}
                    onChange={(e) => setAllocationForm({ ...allocationForm, periodsPerWeek: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Peranan</label>
                  <select
                    value={allocationForm.role || 'MAIN'}
                    onChange={(e) => setAllocationForm({ ...allocationForm, role: e.target.value as any })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="MAIN">MAIN (Utama)</option>
                    <option value="ASSISTANT">ASSISTANT</option>
                    <option value="RELIEF">RELIEF</option>
                    <option value="OBSERVER">OBSERVER</option>
                  </select>
                </div>
              </div>

              <button
                onClick={saveAllocation}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase py-3 rounded-xl transition-all shadow-md"
              >
                Daftar Agihan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: STUDENT MASTER PROFILE FORM */}
      {showStudentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-sm w-full shadow-2xl p-8">
            <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
              <h4 className="text-sm font-black uppercase text-slate-800">
                {editingStudent ? 'Kemas Kini Profil Murid' : studentFormClassPreset === '__PRASEKOLAH__' ? 'Tambah Murid Prasekolah' : 'Daftar Profil Murid'}
              </h4>
              <button
                onClick={() => {
                  setShowStudentModal(false);
                  setStudentFormClassPreset('');
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">ID Murid (MyKid / IC / Khas)</label>
                <input
                  type="text"
                  disabled={!!editingStudent}
                  placeholder="Contoh: 201234130123 atau PRA01"
                  value={studentForm.student_id || ''}
                  onChange={(e) => setStudentForm({ ...studentForm, student_id: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Nama Murid</label>
                <input
                  type="text"
                  placeholder="Nama Penuh"
                  value={studentForm.name || ''}
                  onChange={(e) => setStudentForm({ ...studentForm, name: e.target.value.toUpperCase() })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Jantina</label>
                  <select
                    value={studentForm.gender || 'L'}
                    onChange={(e) => setStudentForm({ ...studentForm, gender: e.target.value as any })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="L">Lelaki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Kaum</label>
                  <select
                    value={studentForm.race || 'Melayu'}
                    onChange={(e) => setStudentForm({ ...studentForm, race: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="Melayu">Melayu</option>
                    <option value="Cina">Cina</option>
                    <option value="India">India</option>
                    <option value="Melanau">Melanau</option>
                    <option value="Iban">Iban</option>
                    <option value="Bumiputera Sabah">Bumiputera Sabah</option>
                    <option value="Bumiputera Sarawak">Bumiputera Sarawak</option>
                    <option value="Lain-lain">Lain-lain</option>
                  </select>
                </div>
              </div>

              {!editingStudent && (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Penempatan Kelas Terus (Sesi {selectedAcademicYear})
                  </label>
                  <select
                    value={studentFormClassPreset}
                    onChange={(e) => setStudentFormClassPreset(e.target.value)}
                    className="w-full bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="">-- Tanpa Kelas Dahulu --</option>
                    <option value="__PRASEKOLAH__">PRASEKOLAH (Prasekolah · Automatik)</option>
                    {classes.map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({formatYearLevelLabel(c.yearGroup)})</option>
                    ))}
                  </select>
                </div>
              )}

              <button
                onClick={saveStudentMaster}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase py-3 rounded-xl transition-all shadow-md cursor-pointer"
              >
                {!editingStudent && studentFormClassPreset ? 'Simpan & Letak Kelas' : 'Simpan Profil Murid'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4B: AUTO-NAIK KELAS PINTAR */}
      {showAutoPromoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-md w-full shadow-2xl p-8 space-y-5">
            <div className="flex justify-between items-center border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2 text-emerald-700">
                <Sparkles size={18} />
                <h4 className="text-sm font-black uppercase">Auto-Naik Kelas Pintar</h4>
              </div>
              <button
                disabled={isAutoPromoting}
                onClick={() => setShowAutoPromoteModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Dari Sesi Asal</label>
                <input
                  type="text"
                  value={autoPromoSourceYear}
                  onChange={(e) => setAutoPromoSourceYear(e.target.value)}
                  placeholder="Contoh: 2026"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Ke Sesi Sasaran</label>
                <input
                  type="text"
                  value={autoPromoTargetYear}
                  onChange={(e) => setAutoPromoTargetYear(e.target.value)}
                  placeholder="Contoh: 2027"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs font-semibold text-slate-700 space-y-1.5">
              <p className="text-[10px] font-black uppercase text-slate-400 mb-1.5">Peraturan Kenaikan Automatik</p>
              <p>• <strong>Tahun 1 → Tahun 2</strong>, <strong>T2 → T3</strong>, <strong>T3 → T4</strong>, <strong>T4 → T5</strong>, <strong>T5 → T6</strong></p>
              <p>• <strong>Tahun 6</strong>: Tamat sekolah (rekod kekal dalam sejarah {autoPromoSourceYear || 'asal'})</p>
              <label className="flex items-start gap-2 pt-2 border-t border-slate-200 mt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPromoIncludePrasekolah}
                  onChange={(e) => setAutoPromoIncludePrasekolah(e.target.checked)}
                  className="mt-0.5 rounded text-emerald-600"
                />
                <span>
                  Naikkan murid <strong>Prasekolah → Tahun 1</strong> (nyahtanda jika murid kekal di Prasekolah)
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isAutoPromoting}
                onClick={() => setShowAutoPromoteModal(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs uppercase cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isAutoPromoting || !autoPromoSourceYear || !autoPromoTargetYear || autoPromoSourceYear === autoPromoTargetYear}
                onClick={handleExecuteAutoPromote}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs uppercase flex items-center gap-2 shadow-md cursor-pointer"
              >
                {isAutoPromoting ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    Memproses...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} />
                    Jalankan Naik Kelas
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: CLASS ENROLLMENT FORM */}
      {showEnrollmentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-sm w-full shadow-2xl p-8">
            <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
              <h4 className="text-sm font-black uppercase text-slate-800">Hubungkan Kelas Murid</h4>
              <button onClick={() => setShowEnrollmentModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X size={20} /></button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Pilih Murid (Dari Master)</label>
                <select
                  value={enrollmentStudentId}
                  onChange={(e) => setEnrollmentStudentId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Pilih Murid --</option>
                  {studentMasters.map(s => (
                    <option key={s.student_id} value={s.student_id}>{s.name} ({s.student_id})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Pilih Kelas (Sesi {selectedAcademicYear})</label>
                <select
                  value={enrollmentClassId}
                  onChange={(e) => setEnrollmentClassId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Pilih Kelas --</option>
                  {!classes.some(c => String(c.name || '').trim().toUpperCase() === 'PRASEKOLAH') && (
                    <option value="__PRASEKOLAH__">PRASEKOLAH (Prasekolah · Automatik)</option>
                  )}
                  {classes.map(c => (
                    <option key={c.id} value={c.id}>{c.name} ({formatYearLevelLabel(c.yearGroup)})</option>
                  ))}
                </select>
              </div>

              <button
                onClick={saveClassEnrollment}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs uppercase py-3 rounded-xl transition-all shadow-md cursor-pointer"
              >
                Hubungkan & Letak Kelas
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: ADMINISTRATOR OVERRIDE WARNING & JUSTIFICATION DIALOG */}
      {showOverrideModal && pendingAllocation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-md w-full shadow-2xl p-8 space-y-6">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-amber-50 text-amber-600 rounded-2xl border border-amber-200">
                <AlertTriangle size={28} />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-black uppercase text-slate-800">
                  Amaran Ambilan Lebih (Override)
                </h4>
                <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">
                  Matriks Agihan Tugas Mengajar
                </p>
              </div>
            </div>

            <div className="bg-amber-50/50 border border-amber-100 p-4 rounded-2xl space-y-2 text-xs text-amber-900 leading-relaxed">
              <p className="font-extrabold text-amber-950">
                Syarat Had Tempoh Mingguan (Peraturan T1):
              </p>
              <p>
                Guru <strong className="uppercase">{pendingAllocation.teacherName}</strong> akan dipasangkan dengan beban mengajar sebanyak <strong className="text-sm font-black">{pendingAllocation.totalPeriods} period</strong> seminggu (Had disyorkan: 32 period).
              </p>
              <p className="font-semibold italic">
                Sila berikan justifikasi rasmi pentadbir untuk melepasi had amaran ini bagi simpanan kekal di dalam Log Audit iSEPADU.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-[10px] font-black uppercase text-slate-400">Justifikasi Kelulusan Pentadbir</label>
              <textarea
                rows={3}
                required
                value={overrideJustification}
                onChange={(e) => setOverrideJustification(e.target.value)}
                placeholder="Contoh: Sekolah Kurang Murid (SKM) / Kekurangan Guru Subjek Teras Sessional..."
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs font-bold text-slate-800 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setShowOverrideModal(false);
                  setPendingAllocation(null);
                  setOverrideJustification('');
                }}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-600 font-extrabold text-xs uppercase py-3 rounded-xl transition-all"
              >
                Batal
              </button>
              <button
                onClick={confirmAllocationOverride}
                className="flex-1 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs uppercase py-3 rounded-xl transition-all shadow-md"
              >
                Lulus & Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: STUDENT PROFILE & EMERGENCY CARD MODAL */}
      <StudentProfileModal
        studentId={activeProfileStudentId}
        isOpen={!!activeProfileStudentId}
        onClose={() => setActiveProfileStudentId(null)}
        academicYear={selectedAcademicYear || '2026'}
      />

      {/* MODAL 8: SCHOOL LOGO UPLOAD & URL EXTRACTION MODAL */}
      <SchoolLogoModal
        isOpen={isLogoModalOpen}
        onClose={() => setIsLogoModalOpen(false)}
        currentLogoUrl={configForm.schoolLogo || schoolConfig?.schoolLogo || ''}
        schoolCode={activeSchoolCode}
        onLogoUpdated={(newLogo) => {
          setConfigForm((prev) => ({ ...prev, schoolLogo: newLogo }));
          setSchoolConfig((prev) => (prev ? { ...prev, schoolLogo: newLogo } : null));
          if (onUpdateSchoolSettings) {
            onUpdateSchoolSettings({
              ...(schoolSettings || {
                schoolName: displaySchoolName,
                schoolCode: activeSchoolCode,
                principalEmail: currentUser?.email || '',
                principalUid: currentUser?.uid || '',
              }),
              schoolLogo: newLogo,
              logoUrl: newLogo,
            });
          }
        }}
      />
    </div>
  );
}

// Reusable Helper Components
interface SubTabBtnProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}

function SubTabBtn({ active, onClick, icon, label }: SubTabBtnProps) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase transition-all ${
        active 
          ? 'bg-slate-900 text-white shadow-md shadow-slate-200' 
          : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}


