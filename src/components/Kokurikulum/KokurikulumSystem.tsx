import React, { useEffect, useState } from 'react';
import { 
  Users, Calendar, FileText, Trophy, BarChart3, 
  Shield, Lock, Plus, Check, X
} from 'lucide-react';
import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { UserProfile, SchoolSettings } from '../../types';
import KokoCommitteeManager from './KokoCommitteeManager';
import KokoAttendanceManager from './KokoAttendanceManager';
import KokoMeetingReportManager from './KokoMeetingReportManager';
import KokoSmartOPRManager, { MaklumanOPRPrefill } from './KokoSmartOPRManager';
import KokoAnalyticsView from './KokoAnalyticsView';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';
import { belongsToSchool, scopedDocId } from '../../utils/schoolTenant';
import { useKokurikulumAccessControl } from '../../utils/kokurikulumAccessControl';
import {
  ModularCard,
  ModuleBreadcrumbBar,
} from '../Shell/ModularPortalComponents';

export type KokoMainTab = 
  | 'committee' 
  | 'attendance' 
  | 'meeting-reports' 
  | 'opr' 
  | 'analytics';

interface Props {
  currentUser: UserProfile;
  profile?: UserProfile;
  role?: 'pentadbir' | 'guru' | 'laporan';
  academicYear?: string;
  schoolSettings?: SchoolSettings | null;
  initialTab?: KokoMainTab;
  oprPrefill?: MaklumanOPRPrefill | null;
  onClearOprPrefill?: () => void;
  modularMode?: boolean;
  jumpToken?: number;
  onBackToMainDashboard?: () => void;
}

export default function KokurikulumSystem({
  currentUser,
  profile,
  role = 'guru',
  academicYear = '2026',
  schoolSettings,
  initialTab,
  oprPrefill,
  onClearOprPrefill,
  modularMode = false,
  jumpToken = 0,
  onBackToMainDashboard,
}: Props) {
  const [activeTab, setActiveTab] = useState<KokoMainTab>(
    oprPrefill ? 'opr' : initialTab || 'committee'
  );
  const [showKokoHub, setShowKokoHub] = useState<boolean>(
    Boolean(modularMode && !oprPrefill && !initialTab)
  );
  const [selectedYear, setSelectedYear] = useState<string>(academicYear || '2026');
  const [availableYears, setAvailableYears] = useState<string[]>(['2026', '2027', '2028']);
  const [showAddYearInput, setShowAddYearInput] = useState<boolean>(false);
  const [newYearInput, setNewYearInput] = useState<string>('');

  const userProfile = profile || currentUser;
  const { schoolCode: activeSchoolCode } = useSchoolTenant();
  const kokoAccess = useKokurikulumAccessControl(userProfile, selectedYear, activeSchoolCode);

  useEffect(() => {
    if (academicYear) {
      setSelectedYear(academicYear);
    }
  }, [academicYear]);

  // Load school academic years from Firestore so Kokurikulum stays in sync with Master Data & AI Setiausaha
  useEffect(() => {
    let active = true;
    async function loadYears() {
      try {
        const snap = await getDocs(collection(db, 'academic_years'));
        if (!active) return;
        const yrList = snap.docs
          .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
          .map((d) => String((d.data() as any).year || '').trim())
          .filter(Boolean);
        setAvailableYears(
          Array.from(new Set(['2026', '2027', '2028', selectedYear, ...yrList]))
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b))
        );
      } catch {
        // Fallback to default years cleanly
      }
    }
    loadYears();
    return () => {
      active = false;
    };
  }, [activeSchoolCode]);

  const addCustomYearValue = async (rawYear: string) => {
    const clean = rawYear.trim();
    if (!clean) return;
    setAvailableYears((prev) =>
      Array.from(new Set([...prev, clean])).sort((a, b) => a.localeCompare(b))
    );
    setSelectedYear(clean);
    setNewYearInput('');
    setShowAddYearInput(false);

    if (kokoAccess.isPrincipalOrAdmin && activeSchoolCode) {
      try {
        const docId = scopedDocId(activeSchoolCode, clean);
        await setDoc(
          doc(db, 'academic_years', docId),
          {
            id: docId,
            schoolCode: activeSchoolCode,
            year: clean,
            status: 'historical',
          },
          { merge: true }
        );
      } catch {
        // Non-admin role or offline fallback still keeps year selectable locally
      }
    }
  };

  const handleAddCustomYear = async () => {
    await addCustomYearValue(newYearInput);
  };

  useEffect(() => {
    if (oprPrefill) {
      setActiveTab('opr');
      setShowKokoHub(false);
    } else if (initialTab) {
      setActiveTab(initialTab);
      setShowKokoHub(false);
    } else if (modularMode && jumpToken > 0) {
      setShowKokoHub(true);
    }
  }, [oprPrefill, initialTab, modularMode, jumpToken]);

  // Prefill state passed from Attendance shortcut to Meeting Report
  const [reportPrefill, setReportPrefill] = useState<{
    groupId: string;
    groupName: string;
    category: 'uniform' | 'club' | 'sport';
    date: string;
    meetingNumber: number;
    present: number;
    absent: number;
    total: number;
    percentage: number;
  } | null>(null);

  // Shortcut triggered from attendance
  const handleNavigateToReport = (prefillData: {
    groupId: string;
    groupName: string;
    category: 'uniform' | 'club' | 'sport';
    date: string;
    meetingNumber: number;
    present: number;
    absent: number;
    total: number;
    percentage: number;
  }) => {
    setReportPrefill(prefillData);
    setActiveTab('meeting-reports');
    setShowKokoHub(false);
  };

  const kokoSubModules: Array<{
    id: KokoMainTab;
    title: string;
    description: string;
    icon: typeof Users;
    iconBoxClass: string;
    accentTextClass: string;
    kickerText: string;
  }> = [
    {
      id: 'committee',
      title: '1. Pengurusan Kokurikulum & Jawatankuasa',
      description: 'Kelola Unit Beruniform, Kelab & Sukan, Guru Penasihat Bersama serta salinan antara sesi.',
      icon: Users,
      iconBoxClass: 'bg-blue-500/15 border-blue-500/30 text-blue-400',
      accentTextClass: 'text-blue-400',
      kickerText: `Sesi ${selectedYear}`,
    },
    {
      id: 'attendance',
      title: '2. Kehadiran Kokurikulum',
      description: 'Rekod kehadiran mingguan murid bagi setiap unit dan paut terus ke laporan perjumpaan.',
      icon: Calendar,
      iconBoxClass: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
      accentTextClass: 'text-emerald-400',
      kickerText: 'Mingguan',
    },
    {
      id: 'meeting-reports',
      title: '3. Laporan Perjumpaan Mingguan (1–12)',
      description: 'Dokumentasi rasmi 12 siri perjumpaan mengikut piawaian KPM dan catatan aktiviti unit.',
      icon: FileText,
      iconBoxClass: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400',
      accentTextClass: 'text-indigo-400',
      kickerText: '12 Siri KPM',
    },
    {
      id: 'opr',
      title: '4. Smart OPR (Pertandingan & Aktiviti)',
      description: 'Laporan pertandingan luar/dalam sekolah lengkap dengan jurulatih dan guru pengiring.',
      icon: Trophy,
      iconBoxClass: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
      accentTextClass: 'text-amber-400',
      kickerText: 'One Page Report',
    },
    {
      id: 'analytics',
      title: '5. Analisis Kokurikulum',
      description: 'Carta pencapaian, kadar kehadiran dan penyertaan murid merentas unit kokurikulum.',
      icon: BarChart3,
      iconBoxClass: 'bg-purple-500/15 border-purple-500/30 text-purple-400',
      accentTextClass: 'text-purple-400',
      kickerText: 'Statistik',
    },
  ];

  const activeKokoMeta = kokoSubModules.find((m) => m.id === activeTab) || kokoSubModules[0];

  const yearAndAccessControls = (
    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
      <div className="flex items-center gap-1.5 bg-slate-950 border border-amber-500/40 px-3 py-1.5 rounded-xl text-xs font-black text-white whitespace-nowrap shrink-0">
        <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span className="text-slate-400 text-[11px]">Tahun:</span>
        <select
          value={selectedYear}
          onChange={(e) => {
            if (e.target.value === '__ADD_YEAR__') {
              setShowAddYearInput(true);
              return;
            }
            setSelectedYear(e.target.value);
          }}
          aria-label="Pilih Tahun Sesi Kokurikulum"
          className="bg-slate-900 text-amber-300 border border-slate-700 rounded-lg px-2 py-0.5 text-xs font-black outline-none cursor-pointer"
        >
          {availableYears.map((yr) => (
            <option key={yr} value={yr}>
              Sesi {yr}
            </option>
          ))}
          <option value="__ADD_YEAR__">+ Tambah Tahun...</option>
        </select>
      </div>

      {showAddYearInput && (
        <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded-xl p-1 shrink-0">
          <input
            type="text"
            value={newYearInput}
            onChange={(e) => setNewYearInput(e.target.value)}
            placeholder="cth: 2029"
            className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-0.5 text-xs text-white font-bold w-20 outline-none"
          />
          <button
            type="button"
            onClick={handleAddCustomYear}
            disabled={!newYearInput.trim()}
            className="p-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white cursor-pointer"
            title="Simpan Tahun"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddYearInput(false);
              setNewYearInput('');
            }}
            className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            title="Batal"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border whitespace-nowrap shrink-0 ${
          kokoAccess.canManageKokoCommittee
            ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
            : 'bg-slate-800/80 border-slate-700 text-slate-300'
        }`}
        title="Kawalan Akses Jawatankuasa Kokurikulum (Hanya GB, PKKK & Setiausaha Kokurikulum boleh sunting Jawatankuasa)"
      >
        {kokoAccess.canManageKokoCommittee ? (
          <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        ) : (
          <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        )}
        <span>Akses: {kokoAccess.kokoRoleLabel}</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {modularMode && onBackToMainDashboard && (
        <div className="print:hidden">
          <ModuleBreadcrumbBar
            parentLabel={showKokoHub ? undefined : 'Kokurikulum'}
            currentLabel={showKokoHub ? 'Pengurusan Kokurikulum' : activeKokoMeta.title}
            onBackToHome={onBackToMainDashboard}
            onBackToParent={showKokoHub ? undefined : () => setShowKokoHub(true)}
            rightContent={yearAndAccessControls}
          />
        </div>
      )}

      {/* ================= MODULAR HUB VIEW OR LEGACY TOP TAB BAR ================= */}
      {modularMode && showKokoHub ? (
        <div className="space-y-5 print:hidden">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2.5">
              <Trophy className="w-6 h-6 text-amber-400 shrink-0" />
              <span>Hab Pengurusan Kokurikulum (Sesi {selectedYear})</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Pilih modul di bawah untuk mengurus Jawatankuasa &amp; Guru Penasihat, Kehadiran, Laporan Perjumpaan 1–12, Smart OPR atau Analisis Kokurikulum.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {kokoSubModules.map((mod) => (
              <ModularCard
                key={mod.id}
                title={mod.title}
                description={mod.description}
                icon={mod.icon}
                iconBoxClass={mod.iconBoxClass}
                accentTextClass={mod.accentTextClass}
                kickerText={mod.kickerText}
                onClick={() => {
                  setActiveTab(mod.id);
                  setShowKokoHub(false);
                }}
              />
            ))}
          </div>
        </div>
      ) : (
        <>
          {!modularMode && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-2.5 sm:p-3 shadow-xl print:hidden">
              <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-2.5">
                <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar min-w-0">
                  <button
                    onClick={() => setActiveTab('committee')}
                    className={`flex items-center space-x-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'committee'
                        ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>1. Pengurusan Kokurikulum & Jawatankuasa</span>
                  </button>

                  <button
                    onClick={() => setActiveTab('attendance')}
                    className={`flex items-center space-x-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'attendance'
                        ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <Calendar className="w-4 h-4" />
                    <span>2. Kehadiran Kokurikulum</span>
                  </button>

                  <button
                    onClick={() => setActiveTab('meeting-reports')}
                    className={`flex items-center space-x-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'meeting-reports'
                        ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    <span>3. Laporan Aktiviti Perjumpaan Mingguan (1–12)</span>
                  </button>

                  <button
                    onClick={() => setActiveTab('opr')}
                    className={`flex items-center space-x-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'opr'
                        ? 'bg-amber-600 text-white shadow-lg shadow-amber-600/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <Trophy className="w-4 h-4" />
                    <span>4. Smart OPR (Pertandingan & Aktiviti)</span>
                  </button>

                  <button
                    onClick={() => setActiveTab('analytics')}
                    className={`flex items-center space-x-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'analytics'
                        ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <BarChart3 className="w-4 h-4" />
                    <span>5. Analisis Kokurikulum</span>
                  </button>
                </div>

                <div className="border-t 2xl:border-t-0 border-slate-800/80 pt-2 2xl:pt-0">
                  {yearAndAccessControls}
                </div>
              </div>
            </div>
          )}

          {/* ================= ACTIVE TAB VIEW ================= */}
          <div>
        {activeTab === 'committee' && (
          <KokoCommitteeManager 
            profile={userProfile} 
            role={role}
            academicYear={selectedYear}
            availableYears={availableYears}
            onAcademicYearChange={setSelectedYear}
            onAddAcademicYear={addCustomYearValue}
            schoolSettings={schoolSettings}
            canManageCommittee={kokoAccess.canManageKokoCommittee}
            kokoRoleLabel={kokoAccess.kokoRoleLabel}
          />
        )}

        {activeTab === 'attendance' && (
          <KokoAttendanceManager 
            profile={userProfile} 
            role={role} 
            academicYear={selectedYear}
            onNavigateToReport={handleNavigateToReport} 
          />
        )}

        {activeTab === 'meeting-reports' && (
          <KokoMeetingReportManager 
            profile={userProfile} 
            role={role} 
            academicYear={selectedYear}
            schoolSettings={schoolSettings}
            prefill={reportPrefill}
            onClearPrefill={() => setReportPrefill(null)}
          />
        )}

        {activeTab === 'opr' && (
          <KokoSmartOPRManager 
            profile={userProfile} 
            role={role} 
            academicYear={selectedYear}
            schoolSettings={schoolSettings}
            prefill={oprPrefill}
            onClearPrefill={onClearOprPrefill}
          />
        )}

            {activeTab === 'analytics' && (
              <KokoAnalyticsView 
                profile={userProfile} 
                academicYear={selectedYear}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

