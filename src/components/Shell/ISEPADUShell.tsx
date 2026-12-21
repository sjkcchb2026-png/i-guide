import React, { useState, useEffect } from 'react';
import { UserProfile, SchoolSettings } from '../../types';
import { db, auth } from '../../firebase';
import { collection, getDocs, query, onSnapshot, doc, updateDoc } from 'firebase/firestore';
import {
  belongsToSchool,
  DEFAULT_SCHOOL_NAME,
  DEFAULT_SCHOOL_SLOGAN,
  isLegacyDefaultSchool,
  resolveRecordSchoolCode,
} from '../../utils/schoolTenant';
import { 
  LayoutDashboard, 
  BookOpen, 
  Clock, 
  Database, 
  LogOut, 
  Users, 
  GraduationCap, 
  Award, 
  ArrowRight, 
  ShieldCheck, 
  ChevronRight,
  School,
  CheckCircle2,
  FileSpreadsheet,
  AlertTriangle,
  BarChart3,
  Trophy,
  Bell,
  Camera,
  Mail,
  Key,
  Bot,
  Target,
  CheckSquare,
  Square,
  FileText,
  Lock,
  HeartHandshake,
  Network,
  Building2,
  Calendar,
  Smartphone,
  ShieldAlert,
  ClipboardList,
} from 'lucide-react';

import SchoolLogo from '../SchoolLogo';
import { SchoolLogoModal } from '../SchoolLogoModal';
import { ChangePasswordModal } from '../ChangePasswordModal';
import SubjectTeacherView from '../Teacher/SubjectTeacherView';
import AcademicAnalysisDashboard, { MainAssessmentMode } from '../Academic/AcademicAnalysisDashboard';
import { PrasekolahAssessmentView } from '../Academic/PrasekolahAssessmentView';
import MasterDataDashboard, { MDSubTab } from '../Dashboard/MasterDataDashboard';
import KokurikulumSystem, { KokoMainTab } from '../Kokurikulum/KokurikulumSystem';
import type { MaklumanOPRPrefill } from '../Kokurikulum/KokoSmartOPRManager';
import { StaffPunchIn } from '../StaffPunchIn';
import { PrincipalDashboard } from '../PrincipalDashboard';
import { TimetableSystem } from '../Timetable/TimetableSystem';
import { AcademicOPRManager } from '../Academic/AcademicOPRManager';
import { PaparanMaklumanView } from '../Dashboard/PaparanMaklumanView';
import { SuratMasukManagerView } from '../SuratMasukManagerView';
import { ReliefSchedulingView } from '../ReliefSchedulingView';
import { AISetiausahaHub } from '../AISetiausaha/AISetiausahaHub';
import { SetiausahaExternalPrefill } from '../AISetiausaha/types';
import { KawalanProgramView } from '../KawalanProgram/KawalanProgramView';
import {
  KawalanProgramDoc,
  PROGRAM_DOMAIN_META,
  PDCA_STAGE_META,
  evaluateProgramSLA,
} from '../../utils/kawalanProgramHelper';
import { useAcademicAccessControl } from '../../utils/academicAccessControl';
import { SahsiahTamanHaiwanView } from '../HEM/SahsiahTamanHaiwanView';
import { CartaOrganisasiCenter } from '../CartaOrganisasi/CartaOrganisasiCenter';
import type { CartaOrgTabId } from '../../utils/cartaOrganisasiHelper';
import {
  GlobalModuleSearchBar,
  ModularCard,
  ModularSearchTarget,
  ModuleBreadcrumbBar,
} from './ModularPortalComponents';

export type Workspace =
  | 'dashboard'
  | 'pentadbiran'
  | 'kawalan-program'
  | 'makluman'
  | 'surat-masuk'
  | 'ai-setiausaha'
  | 'academic'
  | 'hem'
  | 'kokurikulum'
  | 'carta-organisasi'
  | 'attendance'
  | 'master-data';
export type AcademicTab = 'pbd' | 'uasa' | 'prasekolah' | 'analysis' | 'timetable' | 'relief' | 'opr';
type AISetiausahaSubTab = 'OPR' | 'MEMO' | 'MINIT' | 'LANTIKAN' | 'SIJIL';

interface ISEPADUShellProps {
  currentUser: UserProfile;
  schoolSettings: SchoolSettings | null;
  onUpdateSchoolSettings: (updated: SchoolSettings) => void;
  onLogout: () => Promise<void>;
}

export const ISEPADUShell: React.FC<ISEPADUShellProps> = ({
  currentUser,
  schoolSettings,
  onUpdateSchoolSettings,
  onLogout,
}) => {
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace>('dashboard');
  const [academicTab, setAcademicTab] = useState<AcademicTab>('pbd');
  const [academicShowHub, setAcademicShowHub] = useState<boolean>(true);
  const [attendanceShowHub, setAttendanceShowHub] = useState<boolean>(true);
  const [pentadbiranSubView, setPentadbiranSubView] = useState<'hub' | 'relief' | 'kawalan-program'>('hub');
  const [hemShowHub, setHemShowHub] = useState<boolean>(true);
  const [hemViewMode, setHemViewMode] = useState<'MOD_GURU' | 'MOD_PENTADBIR' | undefined>(undefined);
  const [hemAdminSubTab, setHemAdminSubTab] = useState<'RADAR' | 'SKEMA_RULES' | 'REHAB_MAKP' | 'ROTAN_SULIT' | undefined>(undefined);
  const [hemJumpToken, setHemJumpToken] = useState<number>(0);

  const [kokoInitialTab, setKokoInitialTab] = useState<KokoMainTab | undefined>(undefined);
  const [kokoJumpToken, setKokoJumpToken] = useState<number>(0);
  const [aiInitialTab, setAiInitialTab] = useState<AISetiausahaSubTab | undefined>(undefined);
  const [aiJumpToken, setAiJumpToken] = useState<number>(0);
  const [cartaInitialTab, setCartaInitialTab] = useState<CartaOrgTabId | undefined>(undefined);
  const [cartaJumpToken, setCartaJumpToken] = useState<number>(0);
  const [masterInitialSubTab, setMasterInitialSubTab] = useState<MDSubTab | undefined>(undefined);
  const [masterJumpToken, setMasterJumpToken] = useState<number>(0);
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);

  const [analysisInitialMode, setAnalysisInitialMode] = useState<MainAssessmentMode>('PBD');
  const [kokoOprPrefill, setKokoOprPrefill] = useState<MaklumanOPRPrefill | null>(null);
  const [setiausahaPrefill, setSetiausahaPrefill] = useState<SetiausahaExternalPrefill | null>(null);
  const [principalAttendanceView, setPrincipalAttendanceView] = useState<'punch' | 'management'>('management');
  const [isLogoModalOpen, setIsLogoModalOpen] = useState<boolean>(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState<boolean>(
    (currentUser as any).mustChangePassword === true
  );

  // Dashboard counts
  const [personnelCount, setPersonnelCount] = useState<number>(0);
  const [activeAccountCount, setActiveAccountCount] = useState<number>(0);
  const [studentCount, setStudentCount] = useState<number>(0);
  const [pbdCount, setPbdCount] = useState<number>(0);
  const [uasaCount, setUasaCount] = useState<number>(0);
  const [loadingStats, setLoadingStats] = useState<boolean>(true);
  const [myPendingPrograms, setMyPendingPrograms] = useState<KawalanProgramDoc[]>([]);

  const isInspector = String(currentUser.role || '').toUpperCase() === 'INSPECTOR';
  const isPrincipal = currentUser.role === 'PRINCIPAL' && !isInspector;
  const userPosUpper = String((currentUser as any).position || (currentUser as any).jawatan || '').toUpperCase();
  const isAkp =
    !isInspector &&
    (currentUser.category === 'AKP' ||
      currentUser.role === 'AKP' ||
      currentUser.role === 'CLERK' ||
      userPosUpper.includes('PKA') ||
      userPosUpper.includes('PPM') ||
      userPosUpper.includes('PT(') ||
      userPosUpper === 'PT' ||
      userPosUpper.includes('P/O') ||
      userPosUpper.includes('PEMBANTU') ||
      userPosUpper.includes('OPERASI') ||
      userPosUpper.includes('KERANI'));
  const isGuru = ((currentUser.category === 'GURU' || isPrincipal) && !isAkp) || isInspector;
  const activeSchoolCode = resolveRecordSchoolCode(currentUser);
  const displaySchoolName =
    schoolSettings?.schoolName || (isLegacyDefaultSchool(activeSchoolCode) ? DEFAULT_SCHOOL_NAME : activeSchoolCode);
  const displaySchoolCode = schoolSettings?.schoolCode || activeSchoolCode;
  const displaySlogan = schoolSettings?.slogan || DEFAULT_SCHOOL_SLOGAN;
  const displayLogo = schoolSettings?.schoolLogo || schoolSettings?.logoUrl || '';
  const academicAccess = useAcademicAccessControl(currentUser, '2026', displaySchoolCode);

  // Detect Guru Besar & 3 PK roles for HEM Sahsiah Dual-Mode & Rotan Confidential RBAC
  const isPkHem =
    !isInspector &&
    (userPosUpper.includes('PK HEM') ||
      userPosUpper.includes('GPK HEM') ||
      userPosUpper.includes('HAL EHWAL MURID') ||
      (currentUser as any).leadershipRole === 'PK_HEM');
  const isPkPentadbiran =
    userPosUpper.includes('PK PENTADBIRAN') ||
    userPosUpper.includes('PK 1') ||
    userPosUpper.includes('GPK 1') ||
    userPosUpper.includes('KURIKULUM') ||
    (currentUser as any).leadershipRole === 'PK_PENTADBIRAN';
  const isPkKoko =
    userPosUpper.includes('PK KOKO') ||
    userPosUpper.includes('GPK KOKO') ||
    userPosUpper.includes('KOKURIKULUM') ||
    (currentUser as any).leadershipRole === 'PK_KOKURIKULUM';
  const isGuruBesarOrPK =
    isPrincipal || isPkHem || isPkPentadbiran || isPkKoko || academicAccess.isAcademicAdmin || isInspector;
  // Rekod Sulit Hukuman Rotan is strictly unlocked ONLY for Guru Besar & PK HEM (NEVER for INSPECTOR)
  const canAccessRotanConfidential = (isPrincipal || isPkHem) && !isInspector;

  // Real-time countdown (MM:SS) for INSPECTOR visitor mode
  const [inspectorNowMs, setInspectorNowMs] = useState<number>(() => Date.now());
  const mainContainerRef = React.useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isInspector) return;
    const t = setInterval(() => {
      setInspectorNowMs(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, [isInspector]);

  const parseInspectorExpiryMs = (ts: any): number => {
    if (!ts) return 0;
    if (typeof ts?.toMillis === 'function') return ts.toMillis();
    if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
    if (typeof ts === 'number') return ts;
    const p = Date.parse(String(ts));
    return Number.isNaN(p) ? 0 : p;
  };

  const inspectorExpiresAtMs = parseInspectorExpiryMs(currentUser.expiresAt);
  const inspectorRemainingMs =
    inspectorExpiresAtMs > 0 ? Math.max(0, inspectorExpiresAtMs - inspectorNowMs) : 3600 * 1000;
  const inspectorCountdownMMSS = (() => {
    const totalSec = Math.max(0, Math.floor(inspectorRemainingMs / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  })();

  // Global Read-Only DOM Shield for INSPECTOR: hide all Add/Edit/Save/Delete/Import/Sync buttons & block form submissions
  useEffect(() => {
    if (!isInspector) return;
    const root = mainContainerRef.current;
    if (!root) return;

    const mutationActionPattern =
      /(\+\s*Tambah|\bTambah\b|\bSimpan\b|\bPadam\b|\bHapus\b|Kemas\s*Kini|Kemaskini|\bEdit\b|\bImport\b|Segerak\s*4-Arah|Jana\s*ID|Jana\s*Jadual|Jana\s*Auto|Rekod\s*Rotan|Rekod\s*Kesalahan|Rekod\s*Amalan|Beri\s*Markah|Tolak\s*Markah|Daftar\s*Surat|Daftar\s*Program|Punch\s*In|Punch\s*Out|Rollback|Pengunduran|Tetapkan\s*Semula|Lantik|Batal\s*Perubahan|立即提交记录|全班集体奖励|立即修复|保存|删除|新增|同步更新|上传并覆盖)/i;
    const safeNavigationPattern =
      /(Analisis|Jadual|Senarai|Profil|Sejarah|Log\s*Audit|Dashboard|Kembali|Tutup|Cetak|Muat\s*Turun| PDF|Excel|Paparan|Semua|Prasekolah|Tahun)/i;

    const enforceReadOnlyButtons = () => {
      const buttons = root.querySelectorAll('button, input[type="submit"], label[role="button"]');
      buttons.forEach((el) => {
        const htmlEl = el as HTMLElement;
        if (htmlEl.dataset.navControl === 'true') return;
        const text = (htmlEl.textContent || htmlEl.getAttribute('title') || '').trim();
        const isSubmit = htmlEl.getAttribute('type') === 'submit';

        if (isSubmit) {
          htmlEl.style.setProperty('display', 'none', 'important');
          return;
        }
        if (mutationActionPattern.test(text) && !safeNavigationPattern.test(text)) {
          htmlEl.style.setProperty('display', 'none', 'important');
          return;
        }
        // Hide pure icon delete/edit buttons (e.g. trash/edit icons with title or aria-label)
        const titleAttr = (
          htmlEl.getAttribute('title') ||
          htmlEl.getAttribute('aria-label') ||
          ''
        ).toLowerCase();
        if (
          titleAttr.includes('padam') ||
          titleAttr.includes('hapus') ||
          titleAttr.includes('delete') ||
          titleAttr.includes('edit') ||
          titleAttr.includes('simpan') ||
          titleAttr.includes('tambah')
        ) {
          htmlEl.style.setProperty('display', 'none', 'important');
        }
      });

      // Also hide file upload inputs in read-only mode
      const fileInputs = root.querySelectorAll('input[type="file"]');
      fileInputs.forEach((fi) => {
        (fi as HTMLInputElement).disabled = true;
      });
    };

    const blockSubmit = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };

    enforceReadOnlyButtons();
    const observer = new MutationObserver(() => {
      enforceReadOnlyButtons();
    });
    observer.observe(root, { childList: true, subtree: true });
    root.addEventListener('submit', blockSubmit, true);

    return () => {
      observer.disconnect();
      root.removeEventListener('submit', blockSubmit, true);
    };
  }, [
    isInspector,
    activeWorkspace,
    academicTab,
    academicShowHub,
    attendanceShowHub,
    hemShowHub,
    pentadbiranSubView,
  ]);

  // OPPM & PDCA module is currently closed to all users per administrator instruction
  const isOppmPdcaOpen = false;

  // Real-time subscription for current user's personal "Tugasan & OPR Belum Selesai" on home dashboard
  useEffect(() => {
    if (!isOppmPdcaOpen) {
      setMyPendingPrograms([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'kawalan_programs'),
      (snap) => {
        const myNameUpper = (currentUser.name || '').trim().toUpperCase();
        const myEmailLower = (currentUser.email || '').trim().toLowerCase();
        const list: KawalanProgramDoc[] = [];
        snap.forEach((d) => {
          const data = d.data() as KawalanProgramDoc;
          if (!belongsToSchool(data, activeSchoolCode)) return;
          if (data.pdcaStage === 'ACT' || data.pdcaStage === 'CHECK') return;
          const isPic =
            data.picId === currentUser.uid ||
            (data.picName || '').trim().toUpperCase() === myNameUpper ||
            (data.picEmail || '').trim().toLowerCase() === myEmailLower;
          const isAjk =
            Array.isArray(data.ajkMembers) &&
            data.ajkMembers.some(
              (m) =>
                m.teacherId === currentUser.uid ||
                (m.teacherName || '').trim().toUpperCase() === myNameUpper
            );
          if (isPic || isAjk) {
            list.push({ ...data, id: d.id });
          }
        });
        list.sort((a, b) => (a.tarikhMula || '').localeCompare(b.tarikhMula || ''));
        setMyPendingPrograms(list);
      },
      () => {}
    );
    return () => unsub();
  }, [isOppmPdcaOpen, activeSchoolCode, currentUser.uid, currentUser.name, currentUser.email]);

  const handleToggleDashboardChecklist = async (prog: KawalanProgramDoc, itemId: string) => {
    const nowIso = new Date().toISOString();
    const updatedChecklist = (prog.checklist || []).map((item) => {
      if (item.id !== itemId) return item;
      const nextDone = !item.done;
      return {
        ...item,
        done: nextDone,
        completedAt: nextDone ? nowIso : '',
        completedBy: nextDone ? currentUser.name : '',
      };
    });
    const oprItem = updatedChecklist.find((c) => c.stepKey === 'OPR');
    const memoItem = updatedChecklist.find((c) => c.stepKey === 'MEMO');
    const pelItem = updatedChecklist.find((c) => c.stepKey === 'PELAKSANAAN');
    let nextStage = prog.pdcaStage;
    if (oprItem?.done && prog.pdcaStage !== 'ACT') {
      nextStage = 'CHECK';
    } else if ((memoItem?.done || pelItem?.done) && prog.pdcaStage === 'PLAN') {
      nextStage = 'DO';
    }
    try {
      await updateDoc(doc(db, 'kawalan_programs', prog.id), {
        checklist: updatedChecklist,
        pdcaStage: nextStage,
        oprSubmitted: Boolean(oprItem?.done) || Boolean(prog.oprSubmitted),
        updatedAt: nowIso,
      });
    } catch (e) {
      console.warn('Gagal kemaskini checklist dari dashboard:', e);
    }
  };

  useEffect(() => {
    let isMounted = true;
    async function loadStats() {
      try {
        // 1. Fetch Authoritative Core Personnel count via Core API scoped to schoolCode
        let coreCount = 0;
        try {
          const idToken = await auth.currentUser?.getIdToken();
          const coreRes = await fetch(`/api/core/personnel?schoolCode=${encodeURIComponent(activeSchoolCode)}`, {
            headers: { Authorization: `Bearer ${idToken || ''}` }
          });
          if (coreRes.ok) {
            const coreData = await coreRes.json();
            if (Array.isArray(coreData.personnel)) {
              coreCount = coreData.count ?? coreData.personnel.length;
            }
          }
        } catch {
          // If Core API is unreachable, keep 0
        }

        // 2. Fetch Attendance users and academic collections filtered strictly by activeSchoolCode
        const [usersSnap, studentsSnap, pbdSnap, uasaSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'))).catch(() => null),
          getDocs(query(collection(db, 'students'))).catch(() => null),
          getDocs(query(collection(db, 'pbd_results'))).catch(() => null),
          getDocs(query(collection(db, 'uasa_results'))).catch(() => null),
        ]);
        const countScoped = (snap: any) =>
          snap && snap.docs
            ? snap.docs.filter((d: any) => belongsToSchool(d.data(), activeSchoolCode)).length
            : 0;
        if (isMounted) {
          setPersonnelCount(coreCount);
          setActiveAccountCount(countScoped(usersSnap));
          setStudentCount(countScoped(studentsSnap));
          setPbdCount(countScoped(pbdSnap));
          setUasaCount(countScoped(uasaSnap));
          setLoadingStats(false);
        }
      } catch (err) {
        console.warn('Dashboard stats hydration:', err);
        if (isMounted) setLoadingStats(false);
      }
    }
    loadStats();
    return () => {
      isMounted = false;
    };
  }, [activeSchoolCode]);

  useEffect(() => {
    if (!pendingScrollId) return;
    const timer = window.setTimeout(() => {
      const targetEl = document.getElementById(pendingScrollId);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setPendingScrollId(null);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pendingScrollId, activeWorkspace]);

  const scrollToElementOrRoute = (elementId: string, fallbackWorkspace: Workspace) => {
    if (activeWorkspace === fallbackWorkspace) {
      const el = document.getElementById(elementId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    setActiveWorkspace(fallbackWorkspace);
    setPendingScrollId(elementId);
  };

  const openWorkspaceHub = (workspace: Workspace) => {
    setActiveWorkspace(workspace);
    if (workspace === 'attendance') setAttendanceShowHub(true);
    if (workspace === 'pentadbiran') setPentadbiranSubView('hub');
    if (workspace === 'academic') setAcademicShowHub(true);
    if (workspace === 'hem') {
      setHemShowHub(true);
      setHemViewMode(undefined);
      setHemAdminSubTab(undefined);
    }
    if (workspace === 'kokurikulum') {
      setKokoInitialTab(undefined);
      setKokoJumpToken((prev) => prev + 1);
    }
    if (workspace === 'ai-setiausaha') {
      setAiInitialTab(undefined);
      setAiJumpToken((prev) => prev + 1);
    }
    if (workspace === 'carta-organisasi') {
      setCartaInitialTab(undefined);
      setCartaJumpToken((prev) => prev + 1);
    }
    if (workspace === 'master-data') {
      setMasterInitialSubTab(undefined);
      setMasterJumpToken((prev) => prev + 1);
    }
  };

  const handleGlobalSearchSelect = (target: ModularSearchTarget) => {
    switch (target.workspace) {
      case 'surat-masuk':
        setActiveWorkspace('surat-masuk');
        break;
      case 'makluman':
        scrollToElementOrRoute('makluman-direct-section', 'dashboard');
        break;
      case 'attendance':
        setActiveWorkspace('attendance');
        if (target.subTab) {
          setPrincipalAttendanceView(target.subTab);
          setAttendanceShowHub(false);
        } else {
          setAttendanceShowHub(true);
        }
        break;
      case 'pentadbiran':
        if (target.subTab === 'surat-masuk') {
          setActiveWorkspace('surat-masuk');
        } else if (target.subTab === 'makluman') {
          scrollToElementOrRoute('makluman-direct-section', 'dashboard');
        } else {
          setActiveWorkspace('pentadbiran');
          setPentadbiranSubView(target.subTab || 'hub');
        }
        break;
      case 'academic':
        setActiveWorkspace('academic');
        if (target.subTab) {
          if (target.subTab === 'analysis') setAnalysisInitialMode('PBD');
          setAcademicTab(target.subTab);
          setAcademicShowHub(false);
        } else {
          setAcademicShowHub(true);
        }
        break;
      case 'hem':
        setActiveWorkspace('hem');
        if (target.viewMode) {
          setHemViewMode(target.viewMode);
          setHemAdminSubTab(target.adminSubTab || 'RADAR');
          setHemJumpToken((prev) => prev + 1);
          setHemShowHub(false);
        } else {
          setHemShowHub(true);
        }
        break;
      case 'kokurikulum':
        setActiveWorkspace('kokurikulum');
        setKokoInitialTab(target.subTab);
        setKokoJumpToken((prev) => prev + 1);
        break;
      case 'ai-setiausaha':
        setActiveWorkspace('ai-setiausaha');
        setAiInitialTab(target.subTab);
        setAiJumpToken((prev) => prev + 1);
        break;
      case 'carta-organisasi':
        setActiveWorkspace('carta-organisasi');
        setCartaInitialTab(target.subTab);
        setCartaJumpToken((prev) => prev + 1);
        break;
      case 'master-data':
        setActiveWorkspace('master-data');
        setMasterInitialSubTab(target.subTab);
        setMasterJumpToken((prev) => prev + 1);
        break;
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans print:min-h-0 print:bg-white print:text-slate-900">
      {/* ================= GOLDEN READ-ONLY VISITOR BANNER (INSPECTOR ONLY) ================= */}
      {isInspector && (
        <div className="print:hidden sticky top-0 z-50 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-slate-950 px-4 py-2.5 shadow-lg border-b border-amber-300">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-black">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-slate-950 text-amber-300 font-mono text-[11px] uppercase">
                {currentUser.visitorCode || 'INSPECTOR'}
              </span>
              <span>
                👁️ Mod Baca Sahaja (Pegawai Pelawat) · Baki Masa: {inspectorCountdownMMSS}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-bold">
              {currentUser.agencyNote && (
                <span className="hidden md:inline px-2.5 py-0.5 rounded-full bg-amber-950/15 border border-slate-950/20 text-slate-900">
                  🏛️ {currentUser.agencyNote}
                </span>
              )}
              <span className="text-slate-900">
                Semua fungsi tambah/ubah/padam &amp; rekod sulit dikunci
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ================= TOP NAVIGATION BAR (2-TIER FULL-WIDTH ARCHITECTURE) ================= */}
      <header
        className={`print:hidden bg-slate-900/95 backdrop-blur-md border-b border-slate-800 sticky ${
          isInspector ? 'top-10' : 'top-0'
        } z-40 shadow-xl`}
      >
        {/* ROW 1: Top Utility Bar (Left: School Branding | Right: User Name, Role Badge, Single-Line Tukar Kata Laluan & Logout) */}
        <div className="w-full px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-4">
          {/* Left: Branding */}
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="relative group cursor-pointer shrink-0"
              onClick={() => {
                if (isPrincipal) {
                  setIsLogoModalOpen(true);
                } else {
                  setActiveWorkspace('dashboard');
                }
              }}
              title={
                isPrincipal
                  ? 'Klik untuk Tukar Logo Sekolah (Upload / URL)'
                  : 'Kembali ke Dashboard'
              }
            >
              <SchoolLogo
                className="w-10 h-10 sm:w-11 sm:h-11"
                src={displayLogo}
                schoolCode={displaySchoolCode}
              />
              {isPrincipal && (
                <div className="absolute inset-0 bg-black/60 rounded-2xl opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                  <Camera className="w-4 h-4 text-white" />
                </div>
              )}
            </div>

            <div
              className="cursor-pointer min-w-0"
              onClick={() => setActiveWorkspace('dashboard')}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-black text-lg sm:text-xl tracking-tight text-white flex items-center gap-1.5 whitespace-nowrap">
                  iSEPADU <span className="text-blue-500 font-extrabold">AI</span>
                </span>
                <span className="inline-block px-2 py-0.5 text-[10px] bg-blue-950 text-blue-300 border border-blue-800/80 rounded-md font-mono font-bold whitespace-nowrap">
                  {displaySchoolCode}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 font-semibold truncate">
                {displaySchoolName}
                <span className="text-slate-600 mx-1.5 hidden md:inline">|</span>
                <span className="hidden md:inline text-slate-400 font-normal">
                  {displaySlogan}
                </span>
              </p>
            </div>
          </div>

          {/* Right: User Profile, Role Badge, Single-Line Tukar Kata Laluan & Logout */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
            <div className="hidden sm:flex items-center gap-2.5 bg-slate-950/70 border border-slate-800/90 px-3.5 py-1.5 rounded-xl">
              <p className="text-xs sm:text-sm font-black text-white whitespace-nowrap">
                {currentUser.name}
              </p>
              <span className="text-slate-600">·</span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border whitespace-nowrap ${
                  isInspector
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : isPrincipal
                    ? 'bg-indigo-950 text-indigo-300 border-indigo-700/60'
                    : isAkp
                    ? 'bg-amber-950 text-amber-300 border-amber-700/60'
                    : 'bg-emerald-950 text-emerald-300 border-emerald-700/60'
                }`}
              >
                {isInspector
                  ? 'PEGAWAI PELAWAT (BACA SAHAJA)'
                  : currentUser.role === 'PRINCIPAL'
                  ? 'GURU BESAR'
                  : isAkp
                  ? 'AKP / PO'
                  : currentUser.category || 'GURU'}
              </span>
            </div>

            {!isInspector && (
              <button
                type="button"
                onClick={() => setIsPasswordModalOpen(true)}
                title="Tukar Kata Laluan (Kata Laluan Asal: 12345678)"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-indigo-300 border border-slate-700/70 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Key className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="whitespace-nowrap">Tukar Kata Laluan</span>
              </button>
            )}

            <button
              onClick={onLogout}
              title="Log Keluar"
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-rose-400 border border-slate-700/70 transition shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ROW 2: Top Navigation Bar (Utama, Surat Masuk, Makluman + 4 Teras Utama + Global Search Bar) */}
        <div className="w-full bg-slate-950/90 border-t border-slate-800/90 px-4 sm:px-6 lg:px-8 py-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <nav
              aria-label="Navigasi Utama Sekolah"
              className="flex items-center gap-1.5 flex-wrap"
            >
              {/* Utama (Dashboard) */}
              <button
                type="button"
                data-nav-control="true"
                onClick={() => setActiveWorkspace('dashboard')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeWorkspace === 'dashboard'
                    ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                    : 'bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 text-slate-300 shrink-0" />
                <span>Utama</span>
              </button>

              {/* 1. Surat Masuk (PO) */}
              <button
                type="button"
                data-nav-control="true"
                onClick={() => setActiveWorkspace('surat-masuk')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeWorkspace === 'surat-masuk'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : isAkp
                    ? 'bg-blue-950/70 text-blue-300 border border-blue-700/60 hover:bg-blue-900/60 hover:text-white'
                    : 'bg-slate-900 text-slate-200 hover:text-white hover:bg-slate-800 border border-slate-800'
                }`}
              >
                <Mail
                  className={`w-4 h-4 shrink-0 ${
                    activeWorkspace === 'surat-masuk' ? 'text-white' : 'text-blue-400'
                  }`}
                />
                <span>Surat Masuk (PO)</span>
              </button>

              {/* 2. Makluman (Direct View Below) */}
              <button
                type="button"
                data-nav-control="true"
                onClick={() => {
                  if (activeWorkspace === 'surat-masuk') {
                    scrollToElementOrRoute('surat-makluman-direct-section', 'surat-masuk');
                  } else {
                    scrollToElementOrRoute('makluman-direct-section', 'dashboard');
                  }
                }}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeWorkspace === 'makluman'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'bg-slate-900 text-slate-200 hover:text-white hover:bg-slate-800 border border-slate-800'
                }`}
              >
                <Bell
                  className={`w-4 h-4 shrink-0 ${
                    activeWorkspace === 'makluman' ? 'text-white' : 'text-indigo-400'
                  }`}
                />
                <span>Makluman</span>
              </button>

              <span
                aria-hidden="true"
                className="hidden sm:inline-block h-5 w-px bg-slate-800 mx-1"
              />

              {/* 4 Teras Utama Sekolah: Pentadbiran, Kurikulum, HEM, Kokurikulum */}
              <button
                type="button"
                data-nav-control="true"
                onClick={() => openWorkspaceHub('pentadbiran')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeWorkspace === 'pentadbiran'
                    ? 'bg-sky-600 text-white shadow-md shadow-sky-600/30'
                    : 'bg-slate-900 text-slate-200 hover:text-white hover:bg-slate-800 border border-slate-800'
                }`}
              >
                <Building2
                  className={`w-4 h-4 shrink-0 ${
                    activeWorkspace === 'pentadbiran' ? 'text-white' : 'text-sky-400'
                  }`}
                />
                <span>Pentadbiran</span>
              </button>

              {isGuru && !isAkp && (
                <button
                  type="button"
                  data-nav-control="true"
                  onClick={() => openWorkspaceHub('academic')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    activeWorkspace === 'academic'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                      : 'bg-slate-900 text-slate-200 hover:text-white hover:bg-slate-800 border border-slate-800'
                  }`}
                >
                  <BookOpen
                    className={`w-4 h-4 shrink-0 ${
                      activeWorkspace === 'academic' ? 'text-white' : 'text-blue-400'
                    }`}
                  />
                  <span>Kurikulum</span>
                </button>
              )}

              <button
                type="button"
                data-nav-control="true"
                title="Hal Ehwal Murid (HEM)"
                onClick={() => openWorkspaceHub('hem')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeWorkspace === 'hem'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                    : 'bg-slate-900 text-slate-200 hover:text-white hover:bg-slate-800 border border-slate-800'
                }`}
              >
                <HeartHandshake
                  className={`w-4 h-4 shrink-0 ${
                    activeWorkspace === 'hem' ? 'text-white' : 'text-emerald-400'
                  }`}
                />
                <span>HEM</span>
              </button>

              {isGuru && !isAkp && (
                <button
                  type="button"
                  data-nav-control="true"
                  onClick={() => openWorkspaceHub('kokurikulum')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    activeWorkspace === 'kokurikulum'
                      ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                      : 'bg-slate-900 text-slate-200 hover:text-white hover:bg-slate-800 border border-slate-800'
                  }`}
                >
                  <Trophy
                    className={`w-4 h-4 shrink-0 ${
                      activeWorkspace === 'kokurikulum' ? 'text-white' : 'text-amber-400'
                    }`}
                  />
                  <span>Kokurikulum</span>
                </button>
              )}
            </nav>

            {/* Search Input Box for Quick Teacher Discovery */}
            <GlobalModuleSearchBar
              isGuru={isGuru}
              isAkp={isAkp}
              isPrincipalOrInspector={isPrincipal || isInspector}
              isGuruBesarOrPK={isGuruBesarOrPK}
              canAccessRotanConfidential={canAccessRotanConfidential}
              onSelectTarget={handleGlobalSearchSelect}
            />
          </div>
        </div>
      </header>

      {/* ================= WORKSPACE BODY ================= */}
      <main
        ref={mainContainerRef}
        className="flex-1 w-full max-w-none mx-auto p-3 sm:p-5 lg:p-6 print:max-w-none print:p-0"
      >
        
        {/* ---------------- 1. DASHBOARD WORKSPACE (DIRECT MAKLUMAN + MODULAR LAUNCHPAD) ---------------- */}
        {activeWorkspace === 'dashboard' && (
          <div className="space-y-8 animate-fade-in">
            {/* Compact Hero Header + 5 KPI Strip */}
            <div className="bg-gradient-to-r from-blue-950/70 via-slate-900 to-indigo-950/60 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 mb-1.5">
                    <span className="text-emerald-400 font-bold">Sesi Akademik 2026 Aktif</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {isAkp ? 'Portal AKP & Pembantu Operasi (PO)' : 'Portal Bersepadu Warga Sekolah'}
                    </span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    Selamat Kembali, {currentUser.name}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-400 max-w-3xl mt-1">
                    {displaySchoolName} ({displaySchoolCode}) — Semak makluman terkini di bawah atau pilih modul kerja utama dan pusat sokongan.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-nav-control="true"
                    onClick={() => setActiveWorkspace('surat-masuk')}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-blue-600/25 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Mail className="w-4 h-4" />
                    <span>Buka Surat Masuk (PO)</span>
                  </button>
                  <button
                    type="button"
                    data-nav-control="true"
                    onClick={() => openWorkspaceHub('attendance')}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-xl text-xs font-bold transition border border-slate-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Clock className="w-4 h-4 text-emerald-400" />
                    <span>Rekod Kehadiran</span>
                  </button>
                </div>
              </div>

              {/* 5 Clean Tabular KPI Cells */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-4 border-t border-slate-800/80">
                <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl px-4 py-3">
                  <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                    <span>Warga Guru &amp; AKP</span>
                    <Users className="w-3.5 h-3.5 text-blue-400" />
                  </div>
                  <div className="text-xl font-black text-white tabular-nums mt-1">
                    {loadingStats ? '...' : personnelCount}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl px-4 py-3">
                  <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                    <span>Akaun Sistem Aktif</span>
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                  </div>
                  <div className="text-xl font-black text-white tabular-nums mt-1">
                    {loadingStats ? '...' : activeAccountCount}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl px-4 py-3">
                  <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                    <span>Murid Berdaftar</span>
                    <GraduationCap className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <div className="text-xl font-black text-white tabular-nums mt-1">
                    {loadingStats ? '...' : studentCount}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl px-4 py-3">
                  <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                    <span>Rekod PBD</span>
                    <Award className="w-3.5 h-3.5 text-amber-400" />
                  </div>
                  <div className="text-xl font-black text-white tabular-nums mt-1">
                    {loadingStats ? '...' : pbdCount}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl px-4 py-3 col-span-2 sm:col-span-1">
                  <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                    <span>Rekod UASA</span>
                    <BarChart3 className="w-3.5 h-3.5 text-indigo-400" />
                  </div>
                  <div className="text-xl font-black text-white tabular-nums mt-1">
                    {loadingStats ? '...' : uasaCount}
                  </div>
                </div>
              </div>
            </div>

            {/* DIRECT MAKLUMAN SECTION (Rendered Directly Below Top Header/Hero) */}
            <section id="makluman-direct-section" className="scroll-mt-32 space-y-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                    <Bell className="w-5 h-5 text-indigo-400 shrink-0" />
                    <span>Makluman &amp; Tugasan Pintar Sekolah</span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Paparan langsung peringatan mesyuarat, surat masuk, tarikh akhir OPR dan pautan WhatsApp.
                  </p>
                </div>
              </div>
              <PaparanMaklumanView
                currentTeacher={currentUser}
                schoolProfile={schoolSettings}
                isPrincipalOrAdmin={isPrincipal}
                onOpenKokoOPR={(payload) => {
                  setKokoOprPrefill(payload);
                  setKokoInitialTab('opr');
                  setKokoJumpToken((prev) => prev + 1);
                  setActiveWorkspace('kokurikulum');
                }}
                onOpenSetiausahaDoc={(payload) => {
                  setSetiausahaPrefill(payload);
                  setActiveWorkspace('ai-setiausaha');
                }}
              />
            </section>

            {/* MODUL TERAS SEKOLAH (5 INITIAL CORE MODULES) */}
            <section className="space-y-4">
              <div>
                <h3 className="text-base sm:text-lg font-black text-white tracking-tight">
                  Modul Teras Sekolah
                </h3>
                <p className="text-xs text-slate-400">
                  Pilih modul utama untuk membuka menu sub-modul berstruktur.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* 1. Kehadiran */}
                <ModularCard
                  title="1. Kehadiran"
                  description="Kad perekodan Punch In/Out GPS berpagar geofence serta pemantauan laporan kehadiran Guru Besar."
                  icon={Clock}
                  iconBoxClass="bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                  accentTextClass="text-emerald-400"
                  kickerText={isPrincipal || isInspector ? '2 Sub-Modul' : 'Guru & AKP'}
                  onClick={() => openWorkspaceHub('attendance')}
                />

                {/* 2. Pentadbiran */}
                <ModularCard
                  title="2. Pentadbiran"
                  description="Surat Masuk (PO), Makluman, Jadual Ganti, Kawalan Program, AI Setiausaha, Carta Organisasi & Master Data."
                  icon={Building2}
                  iconBoxClass="bg-sky-500/15 border-sky-500/30 text-sky-400"
                  accentTextClass="text-sky-400"
                  kickerText={isPrincipal || isInspector ? '7 Sub-Modul' : '6 Sub-Modul'}
                  onClick={() => openWorkspaceHub('pentadbiran')}
                />

                {/* 3. Kurikulum */}
                {isGuru && !isAkp && (
                  <ModularCard
                    title="3. Kurikulum"
                    description="Pentaksiran PBD, UASA, Prasekolah, Analisis Prestasi, Jadual Waktu Sekolah, Relief & Laporan OPR PLC."
                    icon={BookOpen}
                    iconBoxClass="bg-blue-500/15 border-blue-500/30 text-blue-400"
                    accentTextClass="text-blue-400"
                    kickerText="7 Sub-Modul"
                    onClick={() => openWorkspaceHub('academic')}
                  />
                )}

                {/* 4. Hal Ehwal Murid (HEM) */}
                <ModularCard
                  title="4. Hal Ehwal Murid (HEM)"
                  description="Sahsiah Bersepadu SPI 7/2003, Taman Haiwan Kelas, Radar Sahsiah Pentadbir, Skema & Pemulihan MAKP."
                  icon={HeartHandshake}
                  iconBoxClass="bg-teal-500/15 border-teal-500/30 text-teal-400"
                  accentTextClass="text-teal-400"
                  kickerText={isGuruBesarOrPK ? 'Guru & Pentadbir' : 'Taman Haiwan'}
                  onClick={() => openWorkspaceHub('hem')}
                />

                {/* 5. Kokurikulum */}
                {isGuru && !isAkp && (
                  <ModularCard
                    title="5. Kokurikulum"
                    description="Jawatankuasa Unit & Guru Penasihat Bersama, Kehadiran, Laporan 12 Perjumpaan, Smart OPR & Analisis."
                    icon={Trophy}
                    iconBoxClass="bg-amber-500/15 border-amber-500/30 text-amber-400"
                    accentTextClass="text-amber-400"
                    kickerText="5 Sub-Modul"
                    onClick={() => openWorkspaceHub('kokurikulum')}
                  />
                )}
              </div>
            </section>

            {/* Academic Visual Standard Summary Reference */}
            <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-6">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-400" />
                Standard Visual Pentaksiran &amp; Skala Versi Terkawal (KPM Reference)
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="bg-slate-950/80 p-4 rounded-2xl border border-slate-800/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-2">Standard Warna PBD (TP1–TP6)</span>
                  <div className="flex flex-wrap gap-2">
                    <span className="px-2 py-1 bg-red-950 border border-red-700/60 text-red-300 rounded font-bold">TP1 / TP2 (Intervensi Pantas)</span>
                    <span className="px-2 py-1 bg-amber-950 border border-amber-700/60 text-amber-300 rounded font-bold">TP3 (Pengukuhan)</span>
                    <span className="px-2 py-1 bg-emerald-950 border border-emerald-700/60 text-emerald-300 rounded font-bold">TP4 / TP5 / TP6 (Mencapai Tahap)</span>
                  </div>
                </div>
                <div className="bg-slate-950/80 p-4 rounded-2xl border border-slate-800/60">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-2">Gred Rasmi UASA</span>
                  <div className="flex flex-wrap gap-2">
                    <span className="px-2 py-1 bg-emerald-950 border border-emerald-700/60 text-emerald-300 rounded font-bold">A (82–100) / B (66–81)</span>
                    <span className="px-2 py-1 bg-yellow-950 border border-yellow-700/60 text-yellow-300 rounded font-bold">C (50–65)</span>
                    <span className="px-2 py-1 bg-orange-950 border border-orange-700/60 text-orange-300 rounded font-bold">D (35–49)</span>
                    <span className="px-2 py-1 bg-red-950 border border-red-700/60 text-red-300 rounded font-bold">E (20–34) / F (0–19)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ---------------- PENTADBIRAN MODULAR HUB WORKSPACE ---------------- */}
        {activeWorkspace === 'pentadbiran' && (
          <div className="space-y-6 animate-fade-in">
            <ModuleBreadcrumbBar
              parentLabel={pentadbiranSubView === 'hub' ? undefined : 'Pentadbiran'}
              currentLabel={
                pentadbiranSubView === 'hub'
                  ? 'Pentadbiran Sekolah'
                  : pentadbiranSubView === 'relief'
                  ? 'Jadual Ganti (Relief Guru)'
                  : 'Kawalan Program (PInTaS · OPPM · PDCA)'
              }
              onBackToHome={() => setActiveWorkspace('dashboard')}
              onBackToParent={
                pentadbiranSubView === 'hub'
                  ? undefined
                  : () => setPentadbiranSubView('hub')
              }
            />

            {pentadbiranSubView === 'hub' && (
              <div className="space-y-5">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2.5">
                    <Building2 className="w-6 h-6 text-sky-400 shrink-0" />
                    <span>Hab Pentadbiran Sekolah</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Pengurusan surat masuk rasmi, makluman warga sekolah, jadual ganti guru, kawalan program, AI Setiausaha, carta organisasi dan Master Data (SSOT).
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <ModularCard
                    title="1. Surat Masuk (PO / Pejabat)"
                    description="Pendaftaran surat rasmi masuk dengan penyelarasan terus ke Makluman Guru, Relief & Daftar Word."
                    icon={Mail}
                    iconBoxClass="bg-blue-500/15 border-blue-500/30 text-blue-400"
                    accentTextClass="text-blue-400"
                    kickerText="PO / AKP"
                    onClick={() => setActiveWorkspace('surat-masuk')}
                  />

                  <ModularCard
                    title="2. Makluman & Tugasan Pintar"
                    description="Peringatan tarikh akhir, semakan tugasan, WhatsApp satu-klik & pemantauan guru besar."
                    icon={Bell}
                    iconBoxClass="bg-indigo-500/15 border-indigo-500/30 text-indigo-400"
                    accentTextClass="text-indigo-400"
                    kickerText="Notis Rasmi"
                    onClick={() => setActiveWorkspace('makluman')}
                  />

                  <ModularCard
                    title="3. Jadual Ganti (Relief Guru)"
                    description="Agihan guru ganti automatik apabila terdapat staf berkursus, cuti atau tugasan rasmi."
                    icon={Clock}
                    iconBoxClass="bg-amber-500/15 border-amber-500/30 text-amber-400"
                    accentTextClass="text-amber-400"
                    kickerText="Relief"
                    onClick={() => setPentadbiranSubView('relief')}
                  />

                  <ModularCard
                    title="4. Kawalan Program (PInTaS · OPPM · PDCA)"
                    description="Pusat kawalan perancangan strategik sekolah, pautan Smart OPR & pemantauan SLA 5 hari."
                    icon={Target}
                    iconBoxClass="bg-amber-500/15 border-amber-500/30 text-amber-400"
                    accentTextClass="text-amber-400"
                    kickerText="PDCA"
                    locked={!isOppmPdcaOpen}
                    onClick={() => setPentadbiranSubView('kawalan-program')}
                  />

                  <ModularCard
                    title="5. AI Setiausaha"
                    description="OPR Pintar SKPM, Memo Mesyuarat, Minit PKPA 2/1991, Surat Lantikan MySG dan Penjana Sijil Rasmi."
                    icon={Bot}
                    iconBoxClass="bg-teal-500/15 border-teal-500/30 text-teal-400"
                    accentTextClass="text-teal-400"
                    kickerText="5 Penjana"
                    onClick={() => openWorkspaceHub('ai-setiausaha')}
                  />

                  <ModularCard
                    title="6. Carta Organisasi"
                    description="5 paparan carta dinamik segerak MySG (Induk Ringkas, Lengkap, Kurikulum, HEM, Kokurikulum) + PNG/PDF."
                    icon={Network}
                    iconBoxClass="bg-sky-500/15 border-sky-500/30 text-sky-400"
                    accentTextClass="text-sky-400"
                    kickerText="5 Paparan"
                    onClick={() => openWorkspaceHub('carta-organisasi')}
                  />

                  {(isPrincipal || isInspector) && (
                    <ModularCard
                      title="7. Master Data (SSOT)"
                      description="Identiti sekolah, Sesi Akademik, Profil Guru, Jawatankuasa MySG, Kelas, Murid, Import IDS & Log Audit."
                      icon={Database}
                      iconBoxClass="bg-indigo-500/15 border-indigo-500/30 text-indigo-400"
                      accentTextClass="text-indigo-400"
                      kickerText="11 Sub-Modul"
                      onClick={() => openWorkspaceHub('master-data')}
                    />
                  )}
                </div>
              </div>
            )}

            {pentadbiranSubView === 'relief' && (
              <ReliefSchedulingView
                currentUser={currentUser}
                schoolSettings={schoolSettings}
                onNavigateToSuratMasuk={() => setActiveWorkspace('surat-masuk')}
              />
            )}

            {pentadbiranSubView === 'kawalan-program' &&
              (isOppmPdcaOpen ? (
                <KawalanProgramView
                  currentUser={currentUser}
                  schoolSettings={schoolSettings}
                  onOpenSetiausahaDoc={(payload) => {
                    setSetiausahaPrefill(payload);
                    setActiveWorkspace('ai-setiausaha');
                  }}
                />
              ) : (
                <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-10 sm:p-12 text-center max-w-lg mx-auto my-8 shadow-2xl">
                  <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto mb-5">
                    <Lock className="w-8 h-8" />
                  </div>
                  <h3 className="text-xl font-black text-white mb-2">
                    Kawalan Program (PInTaS · OPPM · PDCA)
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    Modul OPPM dan PDCA Bersepadu telah siap dibina dalam sistem tetapi buat masa ini{' '}
                    <strong className="text-amber-300">tidak dibuka kepada mana-mana pengguna</strong> atas arahan pentadbir.
                  </p>
                  <button
                    type="button"
                    data-nav-control="true"
                    onClick={() => setPentadbiranSubView('hub')}
                    className="mt-6 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    Kembali ke Menu Pentadbiran
                  </button>
                </div>
              ))}
          </div>
        )}

        {/* ---------------- KAWALAN PROGRAM (PInTaS · OPPM · PDCA) WORKSPACE ---------------- */}
        {activeWorkspace === 'kawalan-program' && (
          <div className="animate-fade-in">
            {isOppmPdcaOpen ? (
              <KawalanProgramView
                currentUser={currentUser}
                schoolSettings={schoolSettings}
                onOpenSetiausahaDoc={(payload) => {
                  setSetiausahaPrefill(payload);
                  setActiveWorkspace('ai-setiausaha');
                }}
              />
            ) : (
              <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-10 sm:p-12 text-center max-w-lg mx-auto my-12 shadow-2xl">
                <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto mb-5">
                  <Lock className="w-8 h-8" />
                </div>
                <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  Akses Dikunci · Belum Dibuka
                </span>
                <h3 className="text-xl font-black text-white mt-4 mb-2">
                  Kawalan Program (PInTaS · OPPM · PDCA)
                </h3>
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                  Modul OPPM dan PDCA Bersepadu telah siap dibina dalam sistem tetapi buat masa ini <strong className="text-amber-300">tidak dibuka kepada mana-mana pengguna</strong> atas arahan pentadbir.
                </p>
                <button
                  onClick={() => setActiveWorkspace('dashboard')}
                  className="mt-6 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )}
          </div>
        )}

        {/* ---------------- MAKLUMAN & TUGASAN WHATSAPP WORKSPACE ---------------- */}
        {activeWorkspace === 'makluman' && (
          <div className="space-y-6 animate-fade-in">
            <ModuleBreadcrumbBar
              parentLabel="Pentadbiran"
              currentLabel="Makluman & Tugasan Pintar"
              onBackToHome={() => setActiveWorkspace('dashboard')}
              onBackToParent={() => openWorkspaceHub('pentadbiran')}
            />
            <PaparanMaklumanView
              currentTeacher={currentUser}
              schoolProfile={schoolSettings}
              isPrincipalOrAdmin={isPrincipal}
              onOpenKokoOPR={(payload) => {
                setKokoOprPrefill(payload);
                setKokoInitialTab('opr');
                setKokoJumpToken((prev) => prev + 1);
                setActiveWorkspace('kokurikulum');
              }}
              onOpenSetiausahaDoc={(payload) => {
                setSetiausahaPrefill(payload);
                setActiveWorkspace('ai-setiausaha');
              }}
            />
          </div>
        )}

        {/* ---------------- SURAT MASUK (PEMBANTU OPERASI) + AUTO MAKLUMAN BELOW ---------------- */}
        {activeWorkspace === 'surat-masuk' && (
          <div className="space-y-8 animate-fade-in">
            <ModuleBreadcrumbBar
              currentLabel="Surat Masuk (PO) & Makluman Sekolah"
              onBackToHome={() => setActiveWorkspace('dashboard')}
              rightContent={
                <button
                  type="button"
                  data-nav-control="true"
                  onClick={() => openWorkspaceHub('pentadbiran')}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  Menu Pentadbiran
                </button>
              }
            />

            <SuratMasukManagerView
              currentUid={currentUser.uid}
              currentUserName={currentUser.name}
              schoolProfile={schoolSettings}
              onNavigateToRelief={() => {
                setAcademicTab('relief');
                setAcademicShowHub(false);
                setActiveWorkspace('academic');
              }}
            />

            {/* Auto-rendered Makluman directly below Surat Masuk */}
            <section
              id="surat-makluman-direct-section"
              className="scroll-mt-32 pt-6 border-t border-slate-800/90 space-y-3"
            >
              <div className="px-1">
                <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                  <Bell className="w-5 h-5 text-indigo-400 shrink-0" />
                  <span>Makluman &amp; Tugasan Guru (Paparan Langsung)</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Semua surat masuk yang disegerakkan terus muncul di bawah ini untuk tindakan guru dan warga sekolah.
                </p>
              </div>
              <PaparanMaklumanView
                currentTeacher={currentUser}
                schoolProfile={schoolSettings}
                isPrincipalOrAdmin={isPrincipal}
                onOpenKokoOPR={(payload) => {
                  setKokoOprPrefill(payload);
                  setKokoInitialTab('opr');
                  setKokoJumpToken((prev) => prev + 1);
                  setActiveWorkspace('kokurikulum');
                }}
                onOpenSetiausahaDoc={(payload) => {
                  setSetiausahaPrefill(payload);
                  setActiveWorkspace('ai-setiausaha');
                }}
              />
            </section>
          </div>
        )}

        {/* ---------------- AI SETIAUSAHA HUB WORKSPACE ---------------- */}
        {activeWorkspace === 'ai-setiausaha' && (
          <div className="animate-fade-in">
            <AISetiausahaHub
              currentUser={currentUser}
              schoolSettings={schoolSettings}
              externalPrefill={setiausahaPrefill}
              onClearExternalPrefill={() => setSetiausahaPrefill(null)}
              modularMode
              initialTab={aiInitialTab}
              jumpToken={aiJumpToken}
              onBackToMainDashboard={() => setActiveWorkspace('dashboard')}
              parentModuleLabel="Pentadbiran"
              onBackToParentModule={() => openWorkspaceHub('pentadbiran')}
            />
          </div>
        )}

        {/* ---------------- 2. KURIKULUM (AKADEMIK) MODULAR WORKSPACE ---------------- */}
        {activeWorkspace === 'academic' && (
          <div className="space-y-6 animate-fade-in">
            <ModuleBreadcrumbBar
              parentLabel={academicShowHub ? undefined : 'Kurikulum'}
              currentLabel={
                academicShowHub
                  ? 'Kurikulum & Pentaksiran'
                  : ({
                      pbd: 'PBD (Tahap Penguasaan)',
                      uasa: 'UASA (Sumatif)',
                      prasekolah: 'Pentaksiran Prasekolah Inspirasi',
                      analysis: 'Analisis Prestasi Akademik',
                      timetable: academicAccess.isAcademicAdmin
                        ? 'Jadual Waktu (Matriks Agihan)'
                        : 'Jadual Waktu Saya & Induk',
                      relief: academicAccess.isAcademicAdmin
                        ? 'Jadual Ganti (Relief)'
                        : 'Jadual Ganti Saya (Relief)',
                      opr: 'Laporan OPR (Aktiviti & PLC)',
                    }[academicTab] || 'Kurikulum')
              }
              onBackToHome={() => setActiveWorkspace('dashboard')}
              onBackToParent={academicShowHub ? undefined : () => setAcademicShowHub(true)}
              rightContent={
                <span className="text-[11px] font-mono font-bold text-indigo-300 px-3 py-1 bg-indigo-950/60 border border-indigo-700/60 rounded-lg flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{academicAccess.roleBadges[0] || 'RBAC Aktif'}</span>
                </span>
              }
            />

            {academicShowHub ? (
              <div className="space-y-5">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2.5">
                    <BookOpen className="w-6 h-6 text-blue-400 shrink-0" />
                    <span>Hab Kurikulum &amp; Pentaksiran Akademik</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Pilih sub-modul pentaksiran, analisis prestasi, jadual waktu, jadual ganti atau pelaporan OPR &amp; PLC.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <ModularCard
                    title="1. PBD (Tahap Penguasaan)"
                    description="Pemasukan TP1–TP6 (atau TP1–TP3) dan penjejakan perkembangan TOV, OTI, AR serta ETR."
                    icon={BookOpen}
                    iconBoxClass="bg-blue-500/15 border-blue-500/30 text-blue-400"
                    accentTextClass="text-blue-400"
                    kickerText="Pentaksiran"
                    onClick={() => {
                      setAcademicTab('pbd');
                      setAcademicShowHub(false);
                    }}
                  />
                  <ModularCard
                    title="2. UASA (Sumatif)"
                    description="Pemasukan markah ujian sumatif serta penentuan gred rasmi KPM A hingga F."
                    icon={Award}
                    iconBoxClass="bg-amber-500/15 border-amber-500/30 text-amber-400"
                    accentTextClass="text-amber-400"
                    kickerText="Sumatif"
                    onClick={() => {
                      setAcademicTab('uasa');
                      setAcademicShowHub(false);
                    }}
                  />
                  <ModularCard
                    title="3. Pentaksiran Prasekolah"
                    description="Rekod perkembangan murid 5 & 6 tahun (BM, BC, BI, Matematik, Nilai) & cetakan Slip A4."
                    icon={GraduationCap}
                    iconBoxClass="bg-purple-500/15 border-purple-500/30 text-purple-400"
                    accentTextClass="text-purple-400"
                    kickerText="Prasekolah"
                    onClick={() => {
                      setAcademicTab('prasekolah');
                      setAcademicShowHub(false);
                    }}
                  />
                  <ModularCard
                    title="4. Analisis Prestasi"
                    description="Carta dan jadual perbandingan pencapaian PBD, UASA dan Prasekolah secara terperinci."
                    icon={BarChart3}
                    iconBoxClass="bg-cyan-500/15 border-cyan-500/30 text-cyan-400"
                    accentTextClass="text-cyan-400"
                    kickerText="Graf & KPI"
                    onClick={() => {
                      setAnalysisInitialMode('PBD');
                      setAcademicTab('analysis');
                      setAcademicShowHub(false);
                    }}
                  />
                  <ModularCard
                    title={
                      academicAccess.isAcademicAdmin
                        ? '5. Jadual Waktu (Matriks Agihan)'
                        : '5. Jadual Waktu Saya & Induk'
                    }
                    description="Semakan jadual kelas, jadual individu guru, jadual induk sekolah dan agihan subjek."
                    icon={Calendar}
                    iconBoxClass="bg-indigo-500/15 border-indigo-500/30 text-indigo-400"
                    accentTextClass="text-indigo-400"
                    kickerText="Jadual Waktu"
                    onClick={() => {
                      setAcademicTab('timetable');
                      setAcademicShowHub(false);
                    }}
                  />
                  <ModularCard
                    title={
                      academicAccess.isAcademicAdmin
                        ? '6. Jadual Ganti (Relief)'
                        : '6. Jadual Ganti Saya (Relief)'
                    }
                    description="Rekod guru ganti harian dan semakan jadual relief semasa anda."
                    icon={Clock}
                    iconBoxClass="bg-amber-500/15 border-amber-500/30 text-amber-400"
                    accentTextClass="text-amber-400"
                    kickerText="Relief"
                    onClick={() => {
                      setAcademicTab('relief');
                      setAcademicShowHub(false);
                    }}
                  />
                  <ModularCard
                    title="7. Laporan OPR (Aktiviti & PLC)"
                    description="Pelaporan one-page report aktiviti kurikulum, panitia mata pelajaran dan sesi PLC."
                    icon={FileText}
                    iconBoxClass="bg-teal-500/15 border-teal-500/30 text-teal-400"
                    accentTextClass="text-teal-400"
                    kickerText="Panitia & PLC"
                    onClick={() => {
                      setAcademicTab('opr');
                      setAcademicShowHub(false);
                    }}
                  />
                </div>
              </div>
            ) : (
              <>
                {academicTab === 'pbd' && (
                  <SubjectTeacherView profile={currentUser} initialAssessmentType="PBD" />
                )}

                {academicTab === 'uasa' && (
                  <SubjectTeacherView profile={currentUser} initialAssessmentType="UASA" />
                )}

                {academicTab === 'prasekolah' && (
                  <PrasekolahAssessmentView
                    currentUser={currentUser}
                    schoolSettings={schoolSettings}
                    onOpenAnalysis={() => {
                      setAnalysisInitialMode('PRASEKOLAH');
                      setAcademicTab('analysis');
                    }}
                  />
                )}

                {academicTab === 'analysis' && (
                  <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-6">
                    <AcademicAnalysisDashboard
                      currentUser={currentUser}
                      schoolCode={displaySchoolCode}
                      initialMainMode={analysisInitialMode}
                    />
                  </div>
                )}

                {academicTab === 'timetable' && (
                  <div className="animate-fade-in">
                    <TimetableSystem 
                      activeAcademicYear="2027" 
                      initialTab={academicAccess.isAcademicAdmin ? 'AGIHAN' : 'JG1_50'}
                      schoolCode={displaySchoolCode}
                      schoolName={displaySchoolName}
                      currentUser={currentUser}
                    />
                  </div>
                )}

                {academicTab === 'relief' && (
                  <div className="animate-fade-in">
                    <ReliefSchedulingView
                      currentUser={currentUser}
                      schoolSettings={schoolSettings}
                      onNavigateToSuratMasuk={() => setActiveWorkspace('surat-masuk')}
                    />
                  </div>
                )}

                {academicTab === 'opr' && (
                  <div className="animate-fade-in">
                    <AcademicOPRManager 
                      currentUser={currentUser} 
                      schoolSettings={schoolSettings} 
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ---------------- HEM (HAL EHWAL MURID — SAHSIAH BERSEPADU & TAMAN HAIWAN KELAS) WORKSPACE ---------------- */}
        {activeWorkspace === 'hem' && (
          <div className="space-y-6 animate-fade-in">
            <ModuleBreadcrumbBar
              parentLabel={hemShowHub ? undefined : 'Hal Ehwal Murid (HEM)'}
              currentLabel={
                hemShowHub
                  ? 'Hal Ehwal Murid (HEM)'
                  : hemViewMode === 'MOD_GURU'
                  ? 'Sahsiah & Taman Haiwan (Mod Guru)'
                  : ({
                      RADAR: 'Radar Sahsiah (Mod Pentadbir)',
                      SKEMA_RULES: 'Skema Merit & Demerit SPI 7/2003',
                      REHAB_MAKP: 'Pemulihan & Anugerah MAKP',
                      ROTAN_SULIT: 'Rekod Sulit Hukuman Rotan',
                    }[hemAdminSubTab || 'RADAR'] || 'HEM')
              }
              onBackToHome={() => setActiveWorkspace('dashboard')}
              onBackToParent={hemShowHub ? undefined : () => setHemShowHub(true)}
            />

            {hemShowHub ? (
              <div className="space-y-5">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2.5">
                    <HeartHandshake className="w-6 h-6 text-emerald-400 shrink-0" />
                    <span>Hab Hal Ehwal Murid (HEM) — Sahsiah &amp; Kebajikan</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Sistem Merit-Demerit SPI Bil. 7/2003, Taman Haiwan Kelas (45 spesies 10 tahap evolusi), TV Bilik Darjah &amp; pengurusan pentadbir.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <ModularCard
                    title="1. Rekod Sahsiah & Taman Haiwan (Mod Guru)"
                    description="记分端: Beri markah amalan baik, syiling kasih, evolusi haiwan kelas & paparan TV bilik darjah."
                    icon={Smartphone}
                    iconBoxClass="bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                    accentTextClass="text-emerald-400"
                    kickerText="Mod Guru"
                    onClick={() => {
                      setHemViewMode('MOD_GURU');
                      setHemAdminSubTab('RADAR');
                      setHemJumpToken((prev) => prev + 1);
                      setHemShowHub(false);
                    }}
                  />

                  {isGuruBesarOrPK && (
                    <>
                      <ModularCard
                        title="2. Radar Sahsiah (Mod Pentadbir)"
                        description="Pemantauan skor sahsiah murid seluruh sekolah, analisis tingkah laku & intervensi awal."
                        icon={Building2}
                        iconBoxClass="bg-amber-500/15 border-amber-500/30 text-amber-400"
                        accentTextClass="text-amber-400"
                        kickerText="Pentadbir"
                        onClick={() => {
                          setHemViewMode('MOD_PENTADBIR');
                          setHemAdminSubTab('RADAR');
                          setHemJumpToken((prev) => prev + 1);
                          setHemShowHub(false);
                        }}
                      />
                      <ModularCard
                        title="3. Skema Merit & Demerit"
                        description="Semakan dan penyelarasan kod amalan baik serta kesalahan mengikut SPI Bil. 7/2003."
                        icon={ClipboardList}
                        iconBoxClass="bg-teal-500/15 border-teal-500/30 text-teal-400"
                        accentTextClass="text-teal-400"
                        kickerText="SPI 7/2003"
                        onClick={() => {
                          setHemViewMode('MOD_PENTADBIR');
                          setHemAdminSubTab('SKEMA_RULES');
                          setHemJumpToken((prev) => prev + 1);
                          setHemShowHub(false);
                        }}
                      />
                      <ModularCard
                        title="4. Pemulihan & Anugerah MAKP"
                        description="Penentuan calon Anugerah Sahsiah Terpuji MAKP dan pautan terus penjana Sijil."
                        icon={Award}
                        iconBoxClass="bg-indigo-500/15 border-indigo-500/30 text-indigo-400"
                        accentTextClass="text-indigo-400"
                        kickerText="MAKP"
                        onClick={() => {
                          setHemViewMode('MOD_PENTADBIR');
                          setHemAdminSubTab('REHAB_MAKP');
                          setHemJumpToken((prev) => prev + 1);
                          setHemShowHub(false);
                        }}
                      />
                    </>
                  )}

                  {canAccessRotanConfidential && (
                    <ModularCard
                      title="5. Rekod Sulit Hukuman Rotan"
                      description="Akses terhad Guru Besar & PK HEM mengikut tatacara rasmi SPI Bil. 7/2003."
                      icon={ShieldAlert}
                      iconBoxClass="bg-rose-500/15 border-rose-500/30 text-rose-400"
                      accentTextClass="text-rose-400"
                      kickerText="Sulit · GB / PK HEM"
                      onClick={() => {
                        setHemViewMode('MOD_PENTADBIR');
                        setHemAdminSubTab('ROTAN_SULIT');
                        setHemJumpToken((prev) => prev + 1);
                        setHemShowHub(false);
                      }}
                    />
                  )}
                </div>
              </div>
            ) : (
              <SahsiahTamanHaiwanView
                schoolCode={displaySchoolCode}
                currentUserUid={currentUser.uid}
                currentUserName={currentUser.name}
                currentUserRole={currentUser.role}
                isGuruBesarOrPK={isGuruBesarOrPK}
                canAccessRotanConfidential={canAccessRotanConfidential}
                initialViewMode={hemViewMode}
                initialAdminSubTab={hemAdminSubTab}
                jumpToken={hemJumpToken}
                taughtClasses={
                  (currentUser as any).class_assigned
                    ? [String((currentUser as any).class_assigned)]
                    : []
                }
                onNavigateToAISetiausaha={(prefill) => {
                  setSetiausahaPrefill({
                    targetTab: prefill.targetTab === 'SURAT' ? 'MEMO' : prefill.targetTab,
                    taskItem: {
                      title: prefill.programTitle,
                      programTitle: prefill.programTitle,
                      dueDate: prefill.programDate,
                      programDate: prefill.programDate,
                      pillar: 'HEM',
                      standardGroup: 'Std 3.3',
                      subStandardCode: prefill.skasCode || '3.3.2.1',
                      recipientName: prefill.recipientName,
                      recipientRole: prefill.recipientRole,
                      makpStudents: prefill.makpStudents,
                    },
                  });
                  setActiveWorkspace('ai-setiausaha');
                }}
              />
            )}
          </div>
        )}

        {/* ---------------- KOKURIKULUM WORKSPACE ---------------- */}
        {activeWorkspace === 'kokurikulum' && (
          <div className="animate-fade-in">
            <KokurikulumSystem
              currentUser={currentUser}
              profile={currentUser}
              role={isPrincipal ? 'pentadbir' : 'guru'}
              academicYear="2026"
              schoolSettings={schoolSettings}
              initialTab={kokoInitialTab}
              oprPrefill={kokoOprPrefill}
              onClearOprPrefill={() => setKokoOprPrefill(null)}
              modularMode
              jumpToken={kokoJumpToken}
              onBackToMainDashboard={() => setActiveWorkspace('dashboard')}
            />
          </div>
        )}

        {/* ---------------- CARTA ORGANISASI SEKOLAH WORKSPACE ---------------- */}
        {activeWorkspace === 'carta-organisasi' && (
          <div className="animate-fade-in">
            <CartaOrganisasiCenter
              schoolCode={displaySchoolCode}
              schoolName={displaySchoolName}
              schoolLogo={displayLogo}
              modularMode
              initialTab={cartaInitialTab}
              jumpToken={cartaJumpToken}
              onBackToMainDashboard={() => setActiveWorkspace('dashboard')}
              parentModuleLabel="Pentadbiran"
              onBackToParentModule={() => openWorkspaceHub('pentadbiran')}
            />
          </div>
        )}

        {/* ---------------- 3. KEHADIRAN STAF MODULAR WORKSPACE ---------------- */}
        {activeWorkspace === 'attendance' && (
          <div className="space-y-6 animate-fade-in">
            <ModuleBreadcrumbBar
              parentLabel={attendanceShowHub ? undefined : 'Kehadiran'}
              currentLabel={
                attendanceShowHub
                  ? 'Kehadiran Staf (Guru & AKP)'
                  : (isPrincipal || isInspector) && principalAttendanceView === 'management'
                  ? 'Kawalan & Laporan Guru Besar'
                  : 'Kad Perekodan (Punch In / Out)'
              }
              onBackToHome={() => setActiveWorkspace('dashboard')}
              onBackToParent={
                attendanceShowHub ? undefined : () => setAttendanceShowHub(true)
              }
              rightContent={
                <span className="text-xs text-slate-400 hidden sm:inline">
                  Pengesahan GPS Berpagar (Aktif)
                </span>
              }
            />

            {attendanceShowHub ? (
              <div className="space-y-5">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2.5">
                    <Clock className="w-6 h-6 text-emerald-400 shrink-0" />
                    <span>Hab Kehadiran Staf (Guru &amp; AKP)</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Pilih mod perekodan kehadiran harian berpagar GPS atau pemantauan laporan pentadbir sekolah.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <ModularCard
                    title="1. Kad Perekodan (Punch In / Out)"
                    description="Catat kehadiran masuk dan pulang dua sesi harian dengan pengesahan lokasi geofence sekolah."
                    icon={Clock}
                    iconBoxClass="bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                    accentTextClass="text-emerald-400"
                    kickerText="Staf Harian"
                    onClick={() => {
                      setPrincipalAttendanceView('punch');
                      setAttendanceShowHub(false);
                    }}
                  />

                  {(isPrincipal || isInspector) && (
                    <ModularCard
                      title="2. Kawalan & Laporan Guru Besar"
                      description="Semak status keberadaan staf semasa, rekod lewat, cuti serta eksport laporan kehadiran bulanan."
                      icon={ShieldCheck}
                      iconBoxClass="bg-indigo-500/15 border-indigo-500/30 text-indigo-400"
                      accentTextClass="text-indigo-400"
                      kickerText="Pentadbir"
                      onClick={() => {
                        setPrincipalAttendanceView('management');
                        setAttendanceShowHub(false);
                      }}
                    />
                  )}
                </div>
              </div>
            ) : (isPrincipal || isInspector) && principalAttendanceView === 'management' ? (
              <PrincipalDashboard
                currentUser={currentUser}
                schoolSettings={schoolSettings}
                onUpdateSchoolSettings={onUpdateSchoolSettings}
              />
            ) : (
              <StaffPunchIn currentUser={currentUser} />
            )}
          </div>
        )}

        {/* ---------------- 4. MASTER DATA MODULAR WORKSPACE ---------------- */}
        {activeWorkspace === 'master-data' && (
          <div className="animate-fade-in">
            {isPrincipal || isInspector ? (
              <MasterDataDashboard
                schoolCode={displaySchoolCode}
                schoolSettings={schoolSettings}
                currentUser={currentUser}
                onUpdateSchoolSettings={onUpdateSchoolSettings}
                modularMode
                initialSubTab={masterInitialSubTab}
                jumpToken={masterJumpToken}
                onBackToMainDashboard={() => setActiveWorkspace('dashboard')}
                parentModuleLabel="Pentadbiran"
                onBackToParentModule={() => openWorkspaceHub('pentadbiran')}
              />
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-12 text-center max-w-md mx-auto my-12 shadow-2xl">
                <AlertTriangle className="w-12 h-12 text-rose-400 mx-auto mb-4" />
                <h3 className="text-lg font-bold text-white mb-2">Akses Terhad / Ditolak</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Ruang kerja Master Data dikhaskan untuk Guru Besar dan Pentadbir Sistem sahaja bagi memelihara integriti rekod induk sekolah.
                </p>
                <button
                  type="button"
                  data-nav-control="true"
                  onClick={() => setActiveWorkspace('dashboard')}
                  className="mt-6 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold uppercase transition"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )}
          </div>
        )}

      </main>

      {/* ================= FOOTER ================= */}
      <footer className="print:hidden border-t border-slate-900 bg-slate-950 py-4 text-center text-xs text-slate-500">
        <p>
          iSEPADU AI &copy; {new Date().getFullYear()} · {displaySchoolName} ({displaySchoolCode})
          {' · '}{displaySlogan}
        </p>
      </footer>

      {/* School Logo Upload & URL Extraction Modal */}
      <SchoolLogoModal
        isOpen={isLogoModalOpen}
        onClose={() => setIsLogoModalOpen(false)}
        currentLogoUrl={displayLogo}
        schoolCode={displaySchoolCode}
        onLogoUpdated={(newLogo) => {
          if (onUpdateSchoolSettings) {
            onUpdateSchoolSettings({
              ...(schoolSettings || {
                schoolName: displaySchoolName,
                schoolCode: displaySchoolCode,
                principalEmail: currentUser.email,
                principalUid: currentUser.uid,
              }),
              schoolLogo: newLogo,
              logoUrl: newLogo,
            });
          }
        }}
      />

      {/* Self-Service Change Password Modal */}
      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        teacherId={currentUser.uid}
        userEmail={currentUser.email}
        isFirstLoginDefaultPassword={(currentUser as any).mustChangePassword === true}
        onSuccess={() => {
          (currentUser as any).mustChangePassword = false;
        }}
      />
    </div>
  );
};

export default ISEPADUShell;
