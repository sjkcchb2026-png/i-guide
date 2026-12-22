import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, auth } from '../../lib/firebase';
import { ClassConfig, PersonnelProfile } from '../../types';
import {
  MySGJawatankuasaItem,
  mergeMySGCatalogWithSaved,
} from '../../utils/mysgJawatankuasaCatalog';
import {
  CartaOrgTabId,
  buildCartaOrganisasiData,
  exportChartToPng,
  printCartaLandscapeSinglePage,
} from '../../utils/cartaOrganisasiHelper';
import { KokoCommitteeRecord, KokoGroupLike } from '../../utils/kokoMysgSync';
import {
  belongsToSchool,
  DEFAULT_SCHOOL_NAME,
  isLegacyDefaultSchool,
  normalizeActiveSchoolCode,
  scopedDocId,
} from '../../utils/schoolTenant';
import {
  readLocalMatrixBackup,
  readLocalScheduleBackup,
} from '../../utils/timetablePersistence';
import { CartaIndukRingkasView } from './CartaIndukRingkasView';
import { CartaIndukLengkapView } from './CartaIndukLengkapView';
import {
  CartaKurikulumView,
  CartaHemView,
  CartaKokurikulumView,
} from './CartaJawatankuasaViews';
import {
  Network,
  LayoutGrid,
  BookOpen,
  HeartHandshake,
  Trophy,
  Printer,
  Download,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';

import {
  ModularCard,
  ModuleBreadcrumbBar,
} from '../Shell/ModularPortalComponents';

export interface CartaOrganisasiCenterProps {
  schoolCode?: string;
  schoolName?: string;
  schoolLogo?: string;
  academicYear?: string;
  availableYears?: string[];
  onAcademicYearChange?: (year: string) => void;
  // Optional live props when embedded in MasterDataDashboard
  personnel?: PersonnelProfile[];
  mysgItems?: MySGJawatankuasaItem[];
  classes?: ClassConfig[];
  modularMode?: boolean;
  initialTab?: CartaOrgTabId;
  jumpToken?: number;
  onBackToMainDashboard?: () => void;
  parentModuleLabel?: string;
  onBackToParentModule?: () => void;
}

const CHART_TABS: {
  id: CartaOrgTabId;
  label: string;
  shortLabel: string;
  description: string;
  exportSlug: string;
  icon: React.ReactNode;
  lucideIcon: typeof Network;
  iconBoxClass: string;
  accentTextClass: string;
}[] = [
  {
    id: 'induk_ringkas',
    label: 'Carta Induk (Ringkas)',
    shortLabel: 'Induk Ringkas',
    description: 'Struktur pimpinan utama Guru Besar, tiga Penolong Kanan, setiausaha teras dan AKP.',
    exportSlug: 'Carta_Induk_Ringkas',
    icon: <Network className="w-3.5 h-3.5 shrink-0" />,
    lucideIcon: Network,
    iconBoxClass: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
    accentTextClass: 'text-sky-400',
  },
  {
    id: 'induk_lengkap',
    label: 'Carta Induk (Lengkap Berkotak)',
    shortLabel: 'Induk Lengkap',
    description: 'Carta penuh berkotak seluruh warga sekolah dengan penyelarasan automatik portfolio MySG.',
    exportSlug: 'Carta_Induk_Lengkap',
    icon: <LayoutGrid className="w-3.5 h-3.5 shrink-0" />,
    lucideIcon: LayoutGrid,
    iconBoxClass: 'bg-blue-500/15 border-blue-500/30 text-blue-400',
    accentTextClass: 'text-blue-400',
  },
  {
    id: 'kurikulum',
    label: 'Jawatankuasa Kurikulum',
    shortLabel: 'Kurikulum',
    description: 'Organisasi pentadbiran akademik, Ketua Panitia mata pelajaran dan Guru Kelas.',
    exportSlug: 'Carta_Jawatankuasa_Kurikulum',
    icon: <BookOpen className="w-3.5 h-3.5 shrink-0" />,
    lucideIcon: BookOpen,
    iconBoxClass: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400',
    accentTextClass: 'text-indigo-400',
  },
  {
    id: 'hem',
    label: 'Jawatankuasa HEM',
    shortLabel: 'HEM',
    description: 'Carta jawatankuasa Hal Ehwal Murid, kebajikan, disiplin, SPBT dan pengurusan murid.',
    exportSlug: 'Carta_Jawatankuasa_HEM',
    icon: <HeartHandshake className="w-3.5 h-3.5 shrink-0" />,
    lucideIcon: HeartHandshake,
    iconBoxClass: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
    accentTextClass: 'text-emerald-400',
  },
  {
    id: 'kokurikulum',
    label: 'Jawatankuasa Kokurikulum',
    shortLabel: 'Kokurikulum',
    description: 'Unit Beruniform, Kelab & Sukan termasuk Ketua Guru Penasihat dan Guru Penasihat Bersama.',
    exportSlug: 'Carta_Jawatankuasa_Kokurikulum',
    icon: <Trophy className="w-3.5 h-3.5 shrink-0" />,
    lucideIcon: Trophy,
    iconBoxClass: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
    accentTextClass: 'text-amber-400',
  },
];

export const CartaOrganisasiCenter: React.FC<CartaOrganisasiCenterProps> = ({
  schoolCode: propSchoolCode,
  schoolName: propSchoolName,
  schoolLogo: propSchoolLogo,
  academicYear: propAcademicYear,
  availableYears: propAvailableYears,
  onAcademicYearChange,
  personnel: propPersonnel,
  mysgItems: propMysgItems,
  classes: propClasses,
  modularMode = false,
  initialTab,
  jumpToken = 0,
  onBackToMainDashboard,
  parentModuleLabel,
  onBackToParentModule,
}) => {
  const activeSchoolCode = normalizeActiveSchoolCode(propSchoolCode);
  const displaySchoolName =
    propSchoolName ||
    (isLegacyDefaultSchool(activeSchoolCode) ? DEFAULT_SCHOOL_NAME : activeSchoolCode);

  const [activeTab, setActiveTab] = useState<CartaOrgTabId>(initialTab || 'induk_ringkas');
  const [showChartHub, setShowChartHub] = useState<boolean>(
    Boolean(modularMode && !initialTab)
  );
  const [selectedYear, setSelectedYear] = useState<string>(propAcademicYear || '2026');
  const [availableYears, setAvailableYears] = useState<string[]>(
    propAvailableYears && propAvailableYears.length > 0
      ? propAvailableYears
      : ['2026', '2027', '2028']
  );

  // Live Firestore-backed states (used automatically if props aren't provided, or merged for real-time updates)
  const [livePersonnel, setLivePersonnel] = useState<PersonnelProfile[]>([]);
  const [liveUsers, setLiveUsers] = useState<any[]>([]);
  const [liveMysgItems, setLiveMysgItems] = useState<MySGJawatankuasaItem[]>(() =>
    mergeMySGCatalogWithSaved(null)
  );
  const [liveClasses, setLiveClasses] = useState<ClassConfig[]>([]);
  const [timetableClassTeachers, setTimetableClassTeachers] = useState<Record<number, string>>({});
  const [liveKokoCommittees, setLiveKokoCommittees] = useState<Record<string, KokoCommitteeRecord>>({});
  const [liveKokoGroups, setLiveKokoGroups] = useState<KokoGroupLike[]>([]);
  const [liveSchoolLogo, setLiveSchoolLogo] = useState<string>(propSchoolLogo || '');

  const [exportingPng, setExportingPng] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const chartCaptureRef = useRef<HTMLDivElement | null>(null);
  const printElementId = 'carta-organisasi-printable-sheet';

  useEffect(() => {
    if (propAcademicYear) setSelectedYear(propAcademicYear);
  }, [propAcademicYear]);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      setShowChartHub(false);
    } else if (modularMode && jumpToken > 0) {
      setShowChartHub(true);
    }
  }, [initialTab, jumpToken, modularMode]);

  useEffect(() => {
    if (propAvailableYears && propAvailableYears.length > 0) {
      setAvailableYears(propAvailableYears);
    }
  }, [propAvailableYears]);

  useEffect(() => {
    if (propSchoolLogo !== undefined) {
      setLiveSchoolLogo(propSchoolLogo);
    }
  }, [propSchoolLogo]);

  // 1. Subscribe to school settings/logo & academic years if needed
  useEffect(() => {
    if (propSchoolLogo === undefined) {
      const ref = isLegacyDefaultSchool(activeSchoolCode)
        ? doc(db, 'school_settings', 'general')
        : doc(db, 'schools', activeSchoolCode);
      const unsub = onSnapshot(
        ref,
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            setLiveSchoolLogo(d?.logoUrl || d?.schoolLogo || '');
          }
        },
        () => {}
      );
      return () => unsub();
    }
  }, [activeSchoolCode, propSchoolLogo]);

  useEffect(() => {
    if (propAvailableYears && propAvailableYears.length > 0) return;
    getDocs(collection(db, 'academic_years'))
      .then((snap) => {
        const yrs = snap.docs
          .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
          .map((d) => String(d.data()?.year || ''))
          .filter(Boolean);
        if (yrs.length > 0) {
          setAvailableYears((prev) =>
            Array.from(new Set([...prev, ...yrs])).sort((a, b) => a.localeCompare(b))
          );
        }
      })
      .catch(() => {});
  }, [activeSchoolCode, propAvailableYears]);

  // 2. Real-time subscription to personnel & users (for instant GB/PK/AKP updates)
  useEffect(() => {
    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list = snap.docs
          .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
          .map((d) => ({ ...d.data(), id: d.id }));
        setLiveUsers(list);
      },
      () => {}
    );

    if (propPersonnel && propPersonnel.length > 0) {
      return () => unsubUsers();
    }

    const unsubPersonnel = onSnapshot(
      collection(db, 'personnel'),
      (snap) => {
        const list = snap.docs
          .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
          .map((d) => ({ ...d.data(), id: d.id } as PersonnelProfile));
        if (list.length > 0) {
          setLivePersonnel(list);
        } else {
          // Resilient Core API fallback if Firestore personnel collection is empty
          auth.currentUser
            ?.getIdToken()
            .then((token) =>
              fetch(`/api/core/personnel?schoolCode=${encodeURIComponent(activeSchoolCode)}`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
              })
            )
            .then((res) => (res && res.ok ? res.json() : null))
            .then((data) => {
              if (Array.isArray(data?.personnel) && data.personnel.length > 0) {
                setLivePersonnel(data.personnel as PersonnelProfile[]);
              }
            })
            .catch(() => {});
        }
      },
      () => {}
    );

    return () => {
      unsubUsers();
      unsubPersonnel();
    };
  }, [activeSchoolCode, propPersonnel]);

  // 3. Real-time subscription to MySG Jawatankuasa for selectedYear (when not provided via props)
  useEffect(() => {
    if (propMysgItems && propMysgItems.length > 0) return;
    const aySlug = (selectedYear || '2026').replace(/\//g, '-');
    const mysgPrimaryId = `${activeSchoolCode}_${aySlug}`;
    const catalogDocId = `mysg_catalog_${activeSchoolCode}_${aySlug}`;
    const directGovDocId = `mysg_jawatankuasa_${aySlug}`;
    const govDocId = scopedDocId(activeSchoolCode, `mysg_jawatankuasa_${aySlug}`);

    let cancelled = false;
    const unsub = onSnapshot(
      doc(db, 'mysg_catalog', mysgPrimaryId),
      async (snap) => {
        if (cancelled) return;
        if (snap.metadata.fromCache && !snap.exists()) return;
        if (snap.exists() && Array.isArray(snap.data()?.items) && snap.data().items.length > 0) {
          setLiveMysgItems(mergeMySGCatalogWithSaved(snap.data().items));
          return;
        }
        try {
          const [cSnap, dgSnap, gSnap] = await Promise.all([
            getDoc(doc(db, 'school_config', catalogDocId)).catch(() => null),
            getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
            getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
          ]);
          if (cancelled) return;
          let pick =
            (cSnap?.exists() ? cSnap.data()?.items : null) ||
            (dgSnap?.exists() ? dgSnap.data()?.items : null) ||
            (gSnap?.exists() ? gSnap.data()?.items : null) ||
            null;
          if ((!Array.isArray(pick) || pick.length === 0) && aySlug === '2026') {
            const [altPrimary, altConfig, altDirectGov, altGov] = await Promise.all([
              getDoc(doc(db, 'mysg_catalog', `${activeSchoolCode}_2026-2027`)).catch(() => null),
              getDoc(doc(db, 'school_config', `mysg_catalog_${activeSchoolCode}_2026-2027`)).catch(() => null),
              getDoc(doc(db, 'school_governance', 'mysg_jawatankuasa_2026-2027')).catch(() => null),
              getDoc(doc(db, 'school_governance', scopedDocId(activeSchoolCode, 'mysg_jawatankuasa_2026-2027'))).catch(() => null),
            ]);
            if (cancelled) return;
            pick =
              (altPrimary?.exists() ? altPrimary.data()?.items : null) ||
              (altConfig?.exists() ? altConfig.data()?.items : null) ||
              (altDirectGov?.exists() ? altDirectGov.data()?.items : null) ||
              (altGov?.exists() ? altGov.data()?.items : null) ||
              null;
          }
          setLiveMysgItems(mergeMySGCatalogWithSaved(Array.isArray(pick) ? pick : null));
        } catch {
          if (!cancelled) setLiveMysgItems(mergeMySGCatalogWithSaved(null));
        }
      },
      () => {
        if (!cancelled) setLiveMysgItems(mergeMySGCatalogWithSaved(null));
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [activeSchoolCode, selectedYear, propMysgItems]);

  // 4. Real-time subscription to classes & school_timetables classTeachers
  useEffect(() => {
    const qCls = query(
      collection(db, 'classes'),
      where('academicYear', '==', selectedYear)
    );
    const unsubCls =
      propClasses !== undefined
        ? () => {}
        : onSnapshot(
            qCls,
            (snap) => {
              setLiveClasses(
                snap.docs
                  .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
                  .map((d) => ({ id: d.id, ...d.data() } as ClassConfig))
              );
            },
            () => {}
          );

    // Check timetable schedule & matrix docs + local backup for classTeachers
    const localSched = readLocalScheduleBackup(activeSchoolCode, selectedYear);
    const localMat = readLocalMatrixBackup(activeSchoolCode, selectedYear);
    if (localSched?.classTeachers && Object.values(localSched.classTeachers).some(Boolean)) {
      setTimetableClassTeachers(localSched.classTeachers);
    } else if (localMat?.classTeachers && Object.values(localMat.classTeachers).some(Boolean)) {
      setTimetableClassTeachers(localMat.classTeachers);
    } else {
      setTimetableClassTeachers({});
    }

    const schedRef = doc(
      db,
      'school_timetables',
      scopedDocId(activeSchoolCode, `schedule_${selectedYear}`)
    );
    const matRef = doc(
      db,
      'school_timetables',
      scopedDocId(activeSchoolCode, `matrix_${selectedYear}`)
    );

    const unsubSched = onSnapshot(
      schedRef,
      (snap) => {
        if (snap.exists() && snap.data()?.classTeachers) {
          const ct = snap.data().classTeachers as Record<number, string>;
          if (Object.values(ct).some(Boolean)) {
            setTimetableClassTeachers(ct);
          }
        }
      },
      () => {}
    );
    const unsubMat = onSnapshot(
      matRef,
      (snap) => {
        if (snap.exists() && snap.data()?.classTeachers) {
          const ct = snap.data().classTeachers as Record<number, string>;
          if (Object.values(ct).some(Boolean)) {
            setTimetableClassTeachers((prev) =>
              Object.values(prev).some(Boolean) ? prev : ct
            );
          }
        }
      },
      () => {}
    );

    return () => {
      unsubCls();
      unsubSched();
      unsubMat();
    };
  }, [activeSchoolCode, selectedYear, propClasses]);

  // 5. Real-time subscription to Kokurikulum units & committees (for per-unit Guru Penasihat Bersama)
  useEffect(() => {
    const unsubGroups = onSnapshot(
      collection(db, 'koko_groups'),
      (snap) => {
        const list = snap.docs
          .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
          .map((d) => ({ id: d.id, ...(d.data() as any) } as KokoGroupLike));
        setLiveKokoGroups(list);
      },
      () => {}
    );

    const unsubCommittees = onSnapshot(
      collection(db, 'koko_committees'),
      (snap) => {
        const map: Record<string, KokoCommitteeRecord> = {};
        snap.docs
          .filter((d) => belongsToSchool(d.data() as any, activeSchoolCode))
          .forEach((d) => {
            map[d.id] = d.data() as KokoCommitteeRecord;
          });
        setLiveKokoCommittees(map);
      },
      () => {}
    );

    return () => {
      unsubGroups();
      unsubCommittees();
    };
  }, [activeSchoolCode]);

  const effectivePersonnel = propPersonnel && propPersonnel.length > 0 ? propPersonnel : livePersonnel;
  const effectiveMysgItems = propMysgItems && propMysgItems.length > 0 ? propMysgItems : liveMysgItems;
  const effectiveClasses = propClasses !== undefined ? propClasses : liveClasses;

  const orgData = useMemo(
    () =>
      buildCartaOrganisasiData({
        personnel: effectivePersonnel,
        usersList: liveUsers,
        mysgItems: effectiveMysgItems,
        classes: effectiveClasses,
        timetableClassTeachers,
        kokoCommittees: liveKokoCommittees,
        kokoGroups: liveKokoGroups,
        schoolName: displaySchoolName,
        schoolCode: activeSchoolCode,
        academicYear: selectedYear,
      }),
    [
      effectivePersonnel,
      liveUsers,
      effectiveMysgItems,
      effectiveClasses,
      timetableClassTeachers,
      liveKokoCommittees,
      liveKokoGroups,
      displaySchoolName,
      activeSchoolCode,
      selectedYear,
    ]
  );

  const sessionOptions = useMemo(() => {
    const merged = Array.from(
      new Set(['2026', '2027', '2028', ...availableYears, selectedYear])
    ).filter(Boolean);
    return merged.sort((a, b) => a.localeCompare(b));
  }, [availableYears, selectedYear]);

  const currentTabMeta = CHART_TABS.find((t) => t.id === activeTab) || CHART_TABS[0];

  const handleYearChange = (yr: string) => {
    setSelectedYear(yr);
    onAcademicYearChange?.(yr);
  };

  const handleDownloadPng = async () => {
    setExportingPng(true);
    setNotice(null);
    const res = await exportChartToPng(
      chartCaptureRef.current,
      `${currentTabMeta.exportSlug}_${activeSchoolCode}_Sesi_${selectedYear}`
    );
    setNotice({ type: res.ok ? 'success' : 'error', text: res.message });
    setExportingPng(false);
    setTimeout(() => setNotice(null), 5000);
  };

  const handlePrintPdf = () => {
    setNotice(null);
    printCartaLandscapeSinglePage(
      printElementId,
      `${currentTabMeta.exportSlug}_${activeSchoolCode}_Sesi_${selectedYear}`,
      (msg) => {
        setNotice({ type: 'success', text: msg });
        setTimeout(() => setNotice(null), 6000);
      }
    );
  };

  const activeTabMeta = CHART_TABS.find((t) => t.id === activeTab) || CHART_TABS[0];

  const sessionSelectorBox = (
    <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5">
      <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <label
        htmlFor="carta-sesi-select"
        className="text-[11px] font-bold text-slate-400 whitespace-nowrap"
      >
        Sesi:
      </label>
      <select
        id="carta-sesi-select"
        value={selectedYear}
        onChange={(e) => handleYearChange(e.target.value)}
        className="bg-transparent text-xs font-black text-white focus:outline-none cursor-pointer"
      >
        {sessionOptions.map((yr) => (
          <option key={yr} value={yr} className="bg-slate-900 text-white">
            {yr}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-5">
      {modularMode && onBackToMainDashboard && (
        <div className="print:hidden">
          <ModuleBreadcrumbBar
            parentLabel={showChartHub ? parentModuleLabel : 'Carta Organisasi'}
            currentLabel={showChartHub ? 'Pusat Carta Organisasi' : activeTabMeta.label}
            onBackToHome={onBackToMainDashboard}
            onBackToParent={
              showChartHub ? onBackToParentModule : () => setShowChartHub(true)
            }
            rightContent={sessionSelectorBox}
          />
        </div>
      )}

      {modularMode && showChartHub ? (
        <div className="space-y-5 print:hidden">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg">
            <h2 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
              <Network className="w-5 h-5 text-amber-400 shrink-0" />
              <span>Pusat Carta Organisasi Sekolah ({displaySchoolName})</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Paparan dinamik bersepadu ({orgData.stats.totalAssignedRoles} jawatan diisi ·{' '}
              {orgData.stats.totalPanitiaAssigned} Ketua Panitia ·{' '}
              {orgData.stats.totalClassTeachersAssigned} Guru Kelas ·{' '}
              {orgData.stats.totalAkpAssigned} AKP) — pilih paparan carta untuk melihat, memuat turun PNG atau mencetak A4 Landskap.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {CHART_TABS.map((tab) => (
              <ModularCard
                key={tab.id}
                title={tab.label}
                description={tab.description}
                icon={tab.lucideIcon}
                iconBoxClass={tab.iconBoxClass}
                accentTextClass={tab.accentTextClass}
                kickerText={`Sesi ${selectedYear}`}
                actionLabel="Buka Carta"
                onClick={() => {
                  setActiveTab(tab.id);
                  setShowChartHub(false);
                }}
              />
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* ================= TOP CONTROL BAR (HIDDEN ON PRINT) ================= */}
          <div className="print:hidden bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-lg space-y-3.5">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
                  <Network className="w-5 h-5 text-amber-400 shrink-0" />
                  <span>{modularMode ? activeTabMeta.label : 'Pusat Carta Organisasi Sekolah'}</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Paparan dinamik bersepadu ({orgData.stats.totalAssignedRoles} jawatan diisi ·{' '}
                  {orgData.stats.totalPanitiaAssigned} Ketua Panitia ·{' '}
                  {orgData.stats.totalClassTeachersAssigned} Guru Kelas ·{' '}
                  {orgData.stats.totalAkpAssigned} AKP) — jawatan kosong disembunyikan automatik.
                </p>
              </div>

              {/* Right Action Controls: Sesi + PNG + PDF/Print */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!modularMode && sessionSelectorBox}

                <button
                  type="button"
                  onClick={handleDownloadPng}
                  disabled={exportingPng}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
                >
                  {exportingPng ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Muat Turun PNG</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  <span>Cetak / Eksport PDF (A4 Landskap)</span>
                </button>
              </div>
            </div>

            {!modularMode && (
              <div
                role="tablist"
                aria-label="Paparan Carta Organisasi"
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-2 border-t border-slate-800/80"
              >
                {CHART_TABS.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={isActive}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                          : 'bg-slate-950/60 text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {notice && (
              <div
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                  notice.type === 'success'
                    ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                    : 'bg-rose-950/60 border-rose-700/60 text-rose-300'
                }`}
              >
                {notice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{notice.text}</span>
              </div>
            )}
          </div>

          {/* ================= PRINTABLE / EXPORTABLE CHART CANVAS ================= */}
          <div className="overflow-x-auto pb-2">
            <div
              id={printElementId}
              ref={chartCaptureRef}
              className="bg-white rounded-2xl print:rounded-none"
            >
              {activeTab === 'induk_ringkas' && (
                <CartaIndukRingkasView data={orgData} schoolLogo={liveSchoolLogo} />
              )}
              {activeTab === 'induk_lengkap' && (
                <CartaIndukLengkapView data={orgData} schoolLogo={liveSchoolLogo} />
              )}
              {activeTab === 'kurikulum' && (
                <CartaKurikulumView data={orgData} schoolLogo={liveSchoolLogo} />
              )}
              {activeTab === 'hem' && (
                <CartaHemView data={orgData} schoolLogo={liveSchoolLogo} />
              )}
              {activeTab === 'kokurikulum' && (
                <CartaKokurikulumView data={orgData} schoolLogo={liveSchoolLogo} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default CartaOrganisasiCenter;
