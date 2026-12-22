import React, { useState, useEffect, useMemo } from 'react';
import { Printer, Award, UserCheck, Layers, Users, Calendar, Download, FileText, Archive } from 'lucide-react';
import { collection, doc, getDoc, getDocs, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { UserProfile, SchoolSettings, PersonnelProfile } from '../../types';
import {
  MYSG_DEFAULT_CATALOG,
  MySGJawatankuasaItem,
  TeacherWorkloadRadarItem,
  buildGroupedJKCommittees,
  mergeMySGCatalogWithSaved,
  computeTeacherWorkloadRadar,
  normalizeJawatankuasaIndukKey,
  resolveMySGItemsWithPersonnel,
} from '../../utils/mysgJawatankuasaCatalog';
import { belongsToSchool, scopedDocId } from '../../utils/schoolTenant';
import { triggerSmartPrint, downloadStandalonePrintHtml } from '../../utils/oprPrintHelper';
import { extractKokoUnitNameFromItem } from '../../utils/kokoMysgSync';
import {
  downloadAllSuratPelantikanWord,
  downloadAllSuratPelantikanZip,
} from '../../utils/suratLantikanExportHelper';
import SchoolLogo from '../SchoolLogo';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';

export type SuratLantikanMode = 'TEACHER' | 'COMMITTEE' | 'BATCH_ALL';

interface Props {
  currentUser?: UserProfile | null;
  schoolSettings?: SchoolSettings | null;
  schoolCode: string;
  schoolName: string;
  schoolLogo?: string;
  academicYear?: string;
  availableYears?: string[];
  onAcademicYearChange?: (year: string) => void;
  mysgItems?: MySGJawatankuasaItem[];
  personnel?: PersonnelProfile[];
  principalName?: string;
  initialViewMode?: SuratLantikanMode;
  initialTeacherKey?: string;
  initialCommitteeKey?: string;
}

export const ModuleSuratLantikan: React.FC<Props> = ({
  schoolSettings,
  schoolCode,
  schoolName,
  schoolLogo: propSchoolLogo,
  academicYear = '2026',
  availableYears,
  onAcademicYearChange,
  mysgItems: propItems,
  personnel = [],
  principalName,
  initialViewMode = 'TEACHER',
  initialTeacherKey = '',
  initialCommitteeKey = '',
}) => {
  const { schoolLogo: tenantSchoolLogo } = useSchoolTenant();
  const explicitSchoolLogo =
    propSchoolLogo ||
    schoolSettings?.schoolLogo ||
    (schoolSettings as any)?.logoUrl ||
    tenantSchoolLogo ||
    '';
  const [effectiveYear, setEffectiveYear] = useState<string>(academicYear);
  const [yearOptions, setYearOptions] = useState<string[]>(
    availableYears && availableYears.length > 0 ? availableYears : ['2026', '2027', '2028']
  );
  const [items, setItems] = useState<MySGJawatankuasaItem[]>(
    propItems && propItems.length > 0 ? propItems : MYSG_DEFAULT_CATALOG
  );
  const [governanceReady, setGovernanceReady] = useState<boolean>(
    Boolean(propItems && propItems.length > 0)
  );
  const [viewMode, setViewMode] = useState<SuratLantikanMode>(initialViewMode);
  const [selectedTeacherKey, setSelectedTeacherKey] = useState<string>(initialTeacherKey);
  const [hasUserPickedTeacher, setHasUserPickedTeacher] = useState<boolean>(Boolean(initialTeacherKey));
  const [selectedCommitteeKey, setSelectedCommitteeKey] = useState<string>(initialCommitteeKey);
  const [selectedRecipientInCommittee, setSelectedRecipientInCommittee] =
    useState<string>('ALL_COMMITTEE');
  const [tarikhSurat, setTarikhSurat] = useState<string>(new Date().toISOString().slice(0, 10));
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [downloadingWord, setDownloadingWord] = useState<boolean>(false);
  const [zippingAll, setZippingAll] = useState<boolean>(false);

  const resolvedPrincipalName =
    (principalName || (schoolSettings as any)?.principalName || 'TEO YANG MING').trim() ||
    'TEO YANG MING';

  useEffect(() => {
    setEffectiveYear(academicYear);
  }, [academicYear]);

  useEffect(() => {
    if (availableYears && availableYears.length > 0) {
      setYearOptions(Array.from(new Set([...availableYears, effectiveYear])).sort((a, b) => a.localeCompare(b)));
      return;
    }
    let cancelled = false;
    getDocs(collection(db, 'academic_years'))
      .then((snap) => {
        if (cancelled) return;
        const yrs = snap.docs
          .filter((d) => belongsToSchool(d.data() as any, schoolCode))
          .map((d) => String((d.data() as any).year || '').trim())
          .filter(Boolean);
        setYearOptions(
          Array.from(new Set(['2026', '2027', '2028', effectiveYear, ...yrs])).sort((a, b) =>
            a.localeCompare(b)
          )
        );
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [availableYears, schoolCode, effectiveYear]);

  useEffect(() => {
    if (initialViewMode) {
      setViewMode(initialViewMode);
    }
  }, [initialViewMode]);

  useEffect(() => {
    if (initialTeacherKey) {
      setSelectedTeacherKey(initialTeacherKey);
      setHasUserPickedTeacher(true);
    }
  }, [initialTeacherKey]);

  useEffect(() => {
    if (initialCommitteeKey) {
      setSelectedCommitteeKey(initialCommitteeKey);
      setSelectedRecipientInCommittee('ALL_COMMITTEE');
    }
  }, [initialCommitteeKey]);

  const usePropItems = Boolean(propItems && propItems.length > 0 && effectiveYear === academicYear);

  useEffect(() => {
    if (usePropItems && propItems) {
      setItems(propItems);
      setGovernanceReady(true);
      return;
    }

    setGovernanceReady(false);
    const resolvedSchoolCode = (schoolCode || 'YCC3404').trim() || 'YCC3404';
    const aySlug = (effectiveYear || '2026').replace(/\//g, '-');
    const mysgPrimaryId = `${resolvedSchoolCode}_${aySlug}`;
    const catalogDocId = `mysg_catalog_${resolvedSchoolCode}_${aySlug}`;
    const directGovDocId = `mysg_jawatankuasa_${aySlug}`;
    const govDocId = scopedDocId(resolvedSchoolCode, `mysg_jawatankuasa_${aySlug}`);

    let unsubscribed = false;
    const loadFallback = async () => {
      try {
        const [configSnap, directGovSnap, govSnap] = await Promise.all([
          getDoc(doc(db, 'school_config', catalogDocId)).catch(() => null),
          getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
          getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
        ]);
        if (unsubscribed) return;
        if (configSnap?.exists() && Array.isArray(configSnap.data()?.items)) {
          setItems(mergeMySGCatalogWithSaved(configSnap.data().items));
        } else if (directGovSnap?.exists() && Array.isArray(directGovSnap.data()?.items)) {
          setItems(mergeMySGCatalogWithSaved(directGovSnap.data().items));
        } else if (govSnap?.exists() && Array.isArray(govSnap.data()?.items)) {
          setItems(mergeMySGCatalogWithSaved(govSnap.data().items));
        } else if (aySlug === '2026') {
          const [altPrimary, altConfig, altDirectGov, altGov] = await Promise.all([
            getDoc(doc(db, 'mysg_catalog', `${resolvedSchoolCode}_2026-2027`)).catch(() => null),
            getDoc(doc(db, 'school_config', `mysg_catalog_${resolvedSchoolCode}_2026-2027`)).catch(() => null),
            getDoc(doc(db, 'school_governance', 'mysg_jawatankuasa_2026-2027')).catch(() => null),
            getDoc(doc(db, 'school_governance', scopedDocId(resolvedSchoolCode, 'mysg_jawatankuasa_2026-2027'))).catch(() => null),
          ]);
          if (unsubscribed) return;
          const altPick =
            (altPrimary?.exists() ? altPrimary.data()?.items : null) ||
            (altConfig?.exists() ? altConfig.data()?.items : null) ||
            (altDirectGov?.exists() ? altDirectGov.data()?.items : null) ||
            (altGov?.exists() ? altGov.data()?.items : null) ||
            null;
          setItems(mergeMySGCatalogWithSaved(Array.isArray(altPick) ? altPick : null));
        } else {
          setItems(mergeMySGCatalogWithSaved(null));
        }
      } catch (err) {
        console.warn('Could not load MySG fallback appointments:', err);
      } finally {
        if (!unsubscribed) setGovernanceReady(true);
      }
    };

    const unsub = onSnapshot(
      doc(db, 'mysg_catalog', mysgPrimaryId),
      (snap) => {
        if (unsubscribed) return;
        if (snap.exists() && Array.isArray(snap.data()?.items) && snap.data().items.length > 0) {
          setItems(mergeMySGCatalogWithSaved(snap.data().items));
          setGovernanceReady(true);
        } else {
          loadFallback();
        }
      },
      () => {
        loadFallback();
      }
    );

    return () => {
      unsubscribed = true;
      unsub();
    };
  }, [schoolCode, effectiveYear, academicYear, propItems, usePropItems]);

  const resolvedItems = useMemo(
    () => resolveMySGItemsWithPersonnel(items, personnel),
    [items, personnel]
  );

  const radarList = useMemo(
    () => computeTeacherWorkloadRadar(resolvedItems, personnel),
    [resolvedItems, personnel]
  );

  const groupedCommittees = useMemo(
    () => buildGroupedJKCommittees(resolvedItems, personnel),
    [resolvedItems, personnel]
  );

  const appointedTeachersList = useMemo(() => {
    const withRoles = radarList.filter((r) => r.positionCount > 0 || r.ahliCount > 0);
    return withRoles.length > 0 ? withRoles : radarList;
  }, [radarList]);

  useEffect(() => {
    if (!governanceReady || radarList.length === 0) return;
    if (!hasUserPickedTeacher || !selectedTeacherKey) {
      const firstWithRole =
        radarList.find((r) => r.positionCount > 0 || r.ahliCount > 0) || radarList[0];
      setSelectedTeacherKey(firstWithRole.teacherId || firstWithRole.teacherName);
    }
  }, [governanceReady, radarList, selectedTeacherKey, hasUserPickedTeacher]);

  useEffect(() => {
    if (!governanceReady || groupedCommittees.length === 0) return;
    if (!selectedCommitteeKey) {
      setSelectedCommitteeKey(groupedCommittees[0].indukKey);
    }
  }, [governanceReady, groupedCommittees, selectedCommitteeKey]);

  const currentTeacherRadar = useMemo(() => {
    if (!radarList.length) return null;
    const keyUpper = (selectedTeacherKey || '').trim().toUpperCase();
    return (
      radarList.find(
        (r) =>
          r.teacherId === selectedTeacherKey ||
          r.teacherName.toUpperCase() === keyUpper
      ) || radarList[0]
    );
  }, [radarList, selectedTeacherKey]);

  const currentCommitteeGroup = useMemo(() => {
    if (!groupedCommittees.length) return null;
    const normKey = normalizeJawatankuasaIndukKey(selectedCommitteeKey);
    return (
      groupedCommittees.find(
        (g) =>
          g.indukKey === selectedCommitteeKey ||
          g.indukKey === normKey ||
          g.primaryKodMySG === selectedCommitteeKey
      ) || groupedCommittees[0]
    );
  }, [groupedCommittees, selectedCommitteeKey]);

  const renderHeaderBlock = () => (
    <div className="border-b-2 border-black pb-3 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3.5">
        <SchoolLogo
          src={explicitSchoolLogo || undefined}
          schoolCode={schoolCode}
          className="w-16 h-16 bg-white border-slate-300 shrink-0"
        />
        <div>
          <div className="font-bold text-[11px] tracking-wide">
            KEMENTERIAN PENDIDIKAN MALAYSIA
          </div>
          <div className="font-black text-base uppercase leading-tight">{schoolName}</div>
          <div className="text-xs font-semibold text-slate-700">Kod Sekolah: {schoolCode}</div>
        </div>
      </div>
      <div className="border-2 border-black px-3 py-1 text-center shrink-0">
        <div className="text-[10px] font-black uppercase">WATIKAH PELANTIKAN MYSG</div>
        <div className="text-[10px] font-bold">SESI {effectiveYear}</div>
      </div>
    </div>
  );

  const renderSignatureBlock = () => (
    <>
      <div>Sekian, terima kasih.</div>
      <div className="font-bold">&ldquo;MALAYSIA MADANI&rdquo;</div>
      <div className="font-bold">&ldquo;BERKHIDMAT UNTUK NEGARA&rdquo;</div>

      <div className="pt-6">
        <div>Saya yang menjalankan amanah,</div>
        <div className="mt-10 border-b border-black w-56" />
        <div className="font-bold uppercase mt-1">({resolvedPrincipalName})</div>
        <div>Guru Besar,</div>
        <div>{schoolName}</div>
      </div>
    </>
  );

  const renderTeacherLetterBody = (teacherRadar: TeacherWorkloadRadarItem) => (
    <>
      {renderHeaderBlock()}
      <div className="flex justify-between text-xs pt-2">
        <div>
          Ruj. Kami: {schoolCode}/100-MYSG/{effectiveYear}(
          {teacherRadar.teacherName.slice(0, 6).replace(/\s+/g, '')})
        </div>
        <div>Tarikh: {tarikhSurat}</div>
      </div>

      <div className="pt-2">
        <div>Kepada,</div>
        <div className="font-bold uppercase text-base">{teacherRadar.teacherName}</div>
        <div>Guru {schoolName}</div>
      </div>

      <div>Tuan / Puan,</div>

      <div className="font-bold underline uppercase">
        PELANTIKAN RASMI JAWATANKUASA PENGURUSAN SEKOLAH (PENYELARAS &amp; AHLI JAWATANKUASA) BAGI
        SESI PERSEKOLAHAN {effectiveYear}
      </div>

      <p>Dengan segala hormatnya perkara di atas adalah dirujuk.</p>

      <p>
        2. Sukacita dimaklumkan bahawa pihak pengurusan <strong>{schoolName}</strong> dengan ini
        melantik tuan/puan secara rasmi untuk menjalankan tugas dalam Jawatankuasa Pengurusan
        Sekolah (Pentadbiran, Kurikulum, Hal Ehwal Murid &amp; Kokurikulum) bagi{' '}
        <strong>Sesi Persekolahan {effectiveYear}</strong> dengan jumlah beban keseluruhan{' '}
        <strong>{teacherRadar.totalMata} Mata Beban MySG</strong> seperti ketetapan berikut:
      </p>

      {/* Section A: JR Primary Positions */}
      <div className="space-y-1.5 pt-1">
        <div className="font-bold text-xs uppercase bg-slate-100 px-3 py-1.5 border border-black flex items-center justify-between">
          <span>
            JADUAL A. JAWATAN RASMI (JR): PENYELARAS / SETIAUSAHA / KETUA PANITIA (
            {teacherRadar.positions.length} JAWATAN)
          </span>
          <span>SUB-JUMLAH JR: {teacherRadar.jrMata} MATA</span>
        </div>
        {teacherRadar.positions.length > 0 ? (
          <table className="w-full border-collapse border border-black text-xs">
            <thead>
              <tr className="bg-slate-50">
                <th className="border border-black px-2 py-1 text-left w-8">Bil</th>
                <th className="border border-black px-2 py-1 text-left w-28">Bidang</th>
                <th className="border border-black px-2 py-1 text-left">
                  Jawatan Rasmi (JR) &amp; Jawatankuasa Induk
                </th>
                <th className="border border-black px-2 py-1 text-center w-28">Tahap / Mata</th>
              </tr>
            </thead>
            <tbody>
              {teacherRadar.positions.map((pos, idx) => {
                const unitLabel = extractKokoUnitNameFromItem(pos);
                return (
                  <tr key={`${pos.id || pos.kodMySG}_${idx}`}>
                    <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                    <td className="border border-black px-2 py-1 font-semibold">{pos.pillar}</td>
                    <td className="border border-black px-2 py-1">
                      <div className="font-bold">
                        {pos.jawatanRasmi}
                        {unitLabel ? ` — Unit: ${unitLabel}` : ''}
                      </div>
                      <div className="text-[11px]">
                        {pos.jawatankuasaInduk} · Kod: {pos.kodMySG} ({pos.skpmBucket})
                      </div>
                    </td>
                    <td className="border border-black px-2 py-1 text-center font-bold">
                      {pos.tahapBeban} ({pos.mataBeban}m)
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="text-xs italic px-3 py-2 border border-black">
            Tiada lantikan Jawatan Rasmi (JR) utama direkodkan bagi Sesi {effectiveYear}.
          </div>
        )}
      </div>

      {/* Section B: JK Committee Memberships */}
      <div className="space-y-1.5 pt-2">
        <div className="font-bold text-xs uppercase bg-slate-100 px-3 py-1.5 border border-black flex items-center justify-between">
          <span>
            JADUAL B. AHLI JAWATANKUASA INDUK (JK) ({teacherRadar.ahliPositions.length}{' '}
            JAWATANKUASA)
          </span>
          <span>SUB-JUMLAH JK: {teacherRadar.ahliPositions.length} MATA</span>
        </div>
        {(() => {
          const tId = (teacherRadar.teacherId || '').trim();
          const tNameUpper = (teacherRadar.teacherName || '').trim().toUpperCase();
          const matchesTeacher = (co: { teacherId?: string; teacherName?: string }) =>
            (tId && co.teacherId === tId) ||
            (tNameUpper && (co.teacherName || '').trim().toUpperCase() === tNameUpper);

          const coUnitsByInduk = new Map<string, string[]>();
          resolvedItems.forEach((it) => {
            if (!Array.isArray(it.kokoPenasihatBersama) || it.kokoPenasihatBersama.length === 0) {
              return;
            }
            if (!it.kokoPenasihatBersama.some(matchesTeacher)) return;
            const indukKey = normalizeJawatankuasaIndukKey(it.jawatankuasaInduk);
            const unitName = extractKokoUnitNameFromItem(it) || it.jawatanRasmi;
            const list = coUnitsByInduk.get(indukKey) || [];
            if (unitName && !list.includes(unitName)) {
              list.push(unitName);
            }
            coUnitsByInduk.set(indukKey, list);
          });

          const representedIndukKeys = new Set(
            teacherRadar.ahliPositions.map((p) =>
              normalizeJawatankuasaIndukKey(p.jawatankuasaInduk)
            )
          );
          const extraCoOnlyRows = resolvedItems.filter((it) => {
            if (!Array.isArray(it.kokoPenasihatBersama) || !it.kokoPenasihatBersama.some(matchesTeacher)) {
              return false;
            }
            const indukKey = normalizeJawatankuasaIndukKey(it.jawatankuasaInduk);
            return !representedIndukKeys.has(indukKey);
          });

          const hasAnyRows = teacherRadar.ahliPositions.length > 0 || extraCoOnlyRows.length > 0;

          return hasAnyRows ? (
            <table className="w-full border-collapse border border-black text-xs">
              <thead>
                <tr className="bg-slate-50">
                  <th className="border border-black px-2 py-1 text-left w-8">Bil</th>
                  <th className="border border-black px-2 py-1 text-left w-28">Bidang</th>
                  <th className="border border-black px-2 py-1 text-left">Jawatankuasa Induk (JK)</th>
                  <th className="border border-black px-2 py-1 text-left w-56">Peranan &amp; Mata</th>
                </tr>
              </thead>
              <tbody>
                {teacherRadar.ahliPositions.map((pos, idx) => {
                  const unitNames =
                    coUnitsByInduk.get(normalizeJawatankuasaIndukKey(pos.jawatankuasaInduk)) || [];
                  return (
                    <tr key={`ahli_${pos.id || pos.kodMySG}_${idx}`}>
                      <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                      <td className="border border-black px-2 py-1 font-semibold">{pos.pillar}</td>
                      <td className="border border-black px-2 py-1 font-bold">
                        {pos.jawatankuasaInduk}
                        {unitNames.length > 0 && (
                          <div className="text-[11px] font-normal mt-0.5">
                            Unit: {unitNames.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="border border-black px-2 py-1">
                        {unitNames.length > 0
                          ? 'Guru Penasihat Bersama (1m)'
                          : 'Ahli Jawatankuasa (AJK · 1m)'}
                      </td>
                    </tr>
                  );
                })}
                {extraCoOnlyRows.map((it, eIdx) => {
                  const unitName = extractKokoUnitNameFromItem(it);
                  return (
                    <tr key={`extra_co_${it.id || eIdx}`}>
                      <td className="border border-black px-2 py-1 text-center">
                        {teacherRadar.ahliPositions.length + eIdx + 1}
                      </td>
                      <td className="border border-black px-2 py-1 font-semibold">{it.pillar}</td>
                      <td className="border border-black px-2 py-1 font-bold">
                        {it.jawatankuasaInduk}
                        {unitName && (
                          <div className="text-[11px] font-normal mt-0.5">Unit: {unitName}</div>
                        )}
                      </td>
                      <td className="border border-black px-2 py-1">
                        Guru Penasihat Bersama (Teras JK Induk sama · 0m)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="text-xs italic px-3 py-2 border border-black">
              Tiada keahlian Ahli Jawatankuasa (AJK) tambahan direkodkan bagi Sesi {effectiveYear}.
            </div>
          );
        })()}
      </div>

      <div className="border border-black bg-slate-50 px-3 py-2 text-xs font-bold flex items-center justify-between">
        <span>RUMUSAN MATA BEBAN TUGAS MYSG (SESI {effectiveYear}):</span>
        <span>
          JR ({teacherRadar.jrMata}m) + JK ({teacherRadar.ahliCount}m) = JUMLAH{' '}
          {teacherRadar.totalMata} MATA
        </span>
      </div>

      <p>
        3. Semoga dengan pelantikan ini, tuan/puan dapat melaksanakan amanah dan tanggungjawab
        secara profesional demi kecemerlangan murid dan sekolah sepanjang Sesi Persekolahan{' '}
        {effectiveYear}.
      </p>

      {renderSignatureBlock()}
    </>
  );

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Award className="w-5 h-5 text-amber-400 shrink-0" />

          {/* 3-Mode Switcher: Mode A (Teacher) vs Mode B (Committee) vs Mode C (Batch All Teachers) */}
          <div className="inline-flex flex-wrap bg-slate-950 p-1 rounded-xl border border-slate-800 gap-1">
            <button
              type="button"
              onClick={() => setViewMode('TEACHER')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                viewMode === 'TEACHER'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Mod A: Mengikut Guru (Individu)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('COMMITTEE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                viewMode === 'COMMITTEE'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Mod B: Mengikut Jawatankuasa</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('BATCH_ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                viewMode === 'BATCH_ALL'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Mod C: Cetak Semua Surat Guru ({appointedTeachersList.length} Guru)</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[11px] font-bold text-slate-400">Tahun:</span>
            <select
              value={effectiveYear}
              onChange={(e) => {
                const nextYr = e.target.value;
                setEffectiveYear(nextYr);
                if (onAcademicYearChange) onAcademicYearChange(nextYr);
              }}
              className="bg-transparent text-xs text-white font-black outline-none cursor-pointer"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr} className="bg-slate-900 text-white">
                  {yr}
                </option>
              ))}
            </select>
          </div>

          {viewMode === 'TEACHER' && (
            <select
              value={currentTeacherRadar?.teacherId || currentTeacherRadar?.teacherName || ''}
              onChange={(e) => {
                setSelectedTeacherKey(e.target.value);
                setHasUserPickedTeacher(true);
              }}
              className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-bold"
            >
              {radarList.map((r, idx) => (
                <option key={`${r.teacherId}_${idx}`} value={r.teacherId || r.teacherName}>
                  {r.teacherName} ({r.positionCount} JR · {r.ahliCount} AJK · {r.totalMata}m)
                </option>
              ))}
            </select>
          )}

          {viewMode === 'COMMITTEE' && (
            <>
              <select
                value={currentCommitteeGroup?.indukKey || ''}
                onChange={(e) => {
                  setSelectedCommitteeKey(e.target.value);
                  setSelectedRecipientInCommittee('ALL_COMMITTEE');
                }}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-bold max-w-xs"
              >
                {groupedCommittees.map((g) => (
                  <option key={g.indukKey} value={g.indukKey}>
                    [{g.pillar}] {g.jawatankuasaInduk} ({g.appointedJrTeachers.length} JR ·{' '}
                    {g.ahliList.length} AJK)
                  </option>
                ))}
              </select>

              {currentCommitteeGroup && (
                <select
                  value={selectedRecipientInCommittee}
                  onChange={(e) => setSelectedRecipientInCommittee(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-teal-300 font-bold max-w-xs"
                >
                  <option value="ALL_COMMITTEE">
                    Semua Ahli &amp; Penyelaras ({currentCommitteeGroup.jawatankuasaInduk})
                  </option>
                  {currentCommitteeGroup.appointedJrTeachers.map((jr, idx) => {
                    const matchedItem = currentCommitteeGroup.jrPositions.find((j) => j.id === jr.id);
                    const unitName = matchedItem ? extractKokoUnitNameFromItem(matchedItem) : '';
                    return (
                      <option key={`jr_${jr.id}_${idx}`} value={`JR__${jr.id}`}>
                        JR: {jr.teacherName} — {jr.jawatanRasmi}
                        {unitName ? ` (${unitName})` : ''} ({jr.mataBeban}m)
                      </option>
                    );
                  })}
                  {currentCommitteeGroup.ahliList.map((a, idx) => (
                    <option
                      key={`ajk_${a.teacherId}_${idx}`}
                      value={`AJK__${a.teacherId || a.teacherName}`}
                    >
                      AJK: {a.teacherName} (1m)
                    </option>
                  ))}
                </select>
              )}
            </>
          )}

          <input
            type="date"
            value={tarikhSurat}
            onChange={(e) => setTarikhSurat(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloadingWord || appointedTeachersList.length === 0}
            onClick={async () => {
              setDownloadingWord(true);
              try {
                const res = await downloadAllSuratPelantikanWord({
                  teachers: appointedTeachersList,
                  items: resolvedItems,
                  schoolCode,
                  schoolName,
                  schoolLogoUrl: explicitSchoolLogo,
                  academicYear: effectiveYear,
                  tarikhSurat,
                  principalName: resolvedPrincipalName,
                });
                setExportNotice(res.message);
              } finally {
                setDownloadingWord(false);
              }
            }}
            title={`Muat turun semua ${appointedTeachersList.length} surat guru dalam satu fail Microsoft Word (.doc)`}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>
              {downloadingWord
                ? 'Menjana Word...'
                : `Muat Turun Semua (.doc · ${appointedTeachersList.length})`}
            </span>
          </button>

          <button
            type="button"
            disabled={zippingAll || appointedTeachersList.length === 0}
            onClick={async () => {
              setZippingAll(true);
              try {
                const res = await downloadAllSuratPelantikanZip({
                  teachers: appointedTeachersList,
                  items: resolvedItems,
                  schoolCode,
                  schoolName,
                  schoolLogoUrl: explicitSchoolLogo,
                  academicYear: effectiveYear,
                  tarikhSurat,
                  principalName: resolvedPrincipalName,
                });
                setExportNotice(res.message);
              } finally {
                setZippingAll(false);
              }
            }}
            title={`Muat turun arkib ZIP mengandungi fail Word berasingan bagi setiap guru (${appointedTeachersList.length} guru)`}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{zippingAll ? 'Menjana ZIP...' : `Muat Turun ZIP (${appointedTeachersList.length} Guru)`}</span>
          </button>

          <button
            type="button"
            disabled={appointedTeachersList.length === 0}
            onClick={() => {
              const res = downloadStandalonePrintHtml({
                elementId: 'surat-lantikan-all-teachers-sheet',
                title: `Semua_Surat_Lantikan_Guru_Sesi_${effectiveYear}`,
                orientation: 'portrait',
              });
              setExportNotice(res.message);
            }}
            title="Muat turun fail HTML A4 siap cetak untuk semua surat guru (buka & Simpan sebagai PDF)"
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-700/50 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Semua (PDF/Cetak .html)</span>
          </button>

          <button
            type="button"
            onClick={() =>
              triggerSmartPrint({
                elementId: 'surat-lantikan-mysg-sheet',
                title:
                  viewMode === 'TEACHER'
                    ? `Surat_Lantikan_${currentTeacherRadar?.teacherName || 'Guru'}_Sesi_${effectiveYear}`
                    : viewMode === 'COMMITTEE'
                    ? `Surat_Lantikan_JK_${currentCommitteeGroup?.jawatankuasaInduk || 'MySG'}_Sesi_${effectiveYear}`
                    : `Semua_Surat_Lantikan_Guru_Sesi_${effectiveYear}`,
                orientation: 'portrait',
                onNotice: (msg) => setExportNotice(msg),
              })
            }
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer shadow-md"
          >
            <Printer className="w-4 h-4" />
            <span>
              {viewMode === 'BATCH_ALL'
                ? `Cetak Semua (${appointedTeachersList.length} Guru)`
                : `Cetak (Sesi ${effectiveYear})`}
            </span>
          </button>
        </div>
      </div>

      {exportNotice && (
        <div className="bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-3 print:hidden">
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-emerald-300 hover:text-white font-black cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Printable Official Appointment Letter Sheet */}
      <div id="surat-lantikan-mysg-sheet" className="space-y-8">
        {viewMode === 'TEACHER' && currentTeacherRadar && (
          <div className="bg-white text-black rounded-2xl p-10 shadow-2xl max-w-3xl mx-auto space-y-4 text-sm leading-relaxed">
            {renderTeacherLetterBody(currentTeacherRadar)}
          </div>
        )}

        {viewMode === 'COMMITTEE' && currentCommitteeGroup && (
          <div className="bg-white text-black rounded-2xl p-10 shadow-2xl max-w-3xl mx-auto space-y-4 text-sm leading-relaxed">
            {renderHeaderBlock()}

            <div className="flex justify-between text-xs pt-2">
              <div>
                Ruj. Kami: {schoolCode}/100-{currentCommitteeGroup.primaryKodMySG}/{effectiveYear}(1)
              </div>
              <div>Tarikh: {tarikhSurat}</div>
            </div>

            {(() => {
              let recipientName = `SEMUA PENYELARAS, SETIAUSAHA & AHLI JAWATANKUASA (${currentCommitteeGroup.jawatankuasaInduk.toUpperCase()})`;
              let roleHeading = `PENYELARAS, SETIAUSAHA & AHLI JAWATANKUASA`;

              if (selectedRecipientInCommittee.startsWith('JR__')) {
                const jrId = selectedRecipientInCommittee.replace('JR__', '');
                const matchedJr = currentCommitteeGroup.appointedJrTeachers.find(
                  (j) => j.id === jrId
                );
                const matchedItem = currentCommitteeGroup.jrPositions.find((j) => j.id === jrId);
                const unitLabel = matchedItem ? extractKokoUnitNameFromItem(matchedItem) : '';
                if (matchedJr) {
                  recipientName = matchedJr.teacherName;
                  roleHeading = `${matchedJr.jawatanRasmi.toUpperCase()}${unitLabel ? ` — UNIT: ${unitLabel.toUpperCase()}` : ''} (${matchedJr.mataBeban} MATA BEBAN)`;
                }
              } else if (selectedRecipientInCommittee.startsWith('AJK__')) {
                const ajkKey = selectedRecipientInCommittee.replace('AJK__', '');
                const matchedAjk = currentCommitteeGroup.ahliList.find(
                  (a) => a.teacherId === ajkKey || a.teacherName === ajkKey
                );
                if (matchedAjk) {
                  recipientName = matchedAjk.teacherName;
                  roleHeading = `AHLI JAWATANKUASA (AJK · 1 MATA BEBAN)`;
                }
              }

              return (
                <>
                  <div className="pt-2">
                    <div>Kepada,</div>
                    <div className="font-bold uppercase text-base">{recipientName}</div>
                    <div>Guru {schoolName}</div>
                  </div>

                  <div>Tuan / Puan,</div>

                  <div className="font-bold underline uppercase">
                    PELANTIKAN RASMI {roleHeading} — {currentCommitteeGroup.jawatankuasaInduk.toUpperCase()}{' '}
                    BAGI SESI PERSEKOLAHAN {effectiveYear}
                  </div>

                  <p>Dengan segala hormatnya perkara di atas adalah dirujuk.</p>

                  <p>
                    2. Sukacita dimaklumkan bahawa pihak pengurusan <strong>{schoolName}</strong>{' '}
                    dengan ini melantik tuan/puan secara rasmi untuk menganggotai dan melaksanakan
                    tugas di bawah <strong>{currentCommitteeGroup.jawatankuasaInduk}</strong> (Bidang:{' '}
                    <strong>{currentCommitteeGroup.pillar}</strong> · SKPM:{' '}
                    <strong>{currentCommitteeGroup.skpmBucket}</strong>) bagi{' '}
                    <strong>Sesi Persekolahan {effectiveYear}</strong> seperti senarai jawatankuasa
                    berikut:
                  </p>
                </>
              );
            })()}

            {/* Committee Table 1: JR Positions (Penyelaras / Setiausaha / Ketua) */}
            <div className="space-y-1.5 pt-1">
              <div className="font-bold text-xs uppercase bg-slate-100 px-3 py-1.5 border border-black">
                A. BARISAN PENYELARAS / SETIAUSAHA / KETUA (JAWATAN RASMI · JR)
              </div>
              <table className="w-full border-collapse border border-black text-xs">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-black px-2 py-1 text-left w-8">Bil</th>
                    <th className="border border-black px-2 py-1 text-left w-28">Kod MySG</th>
                    <th className="border border-black px-2 py-1 text-left">Jawatan Rasmi (JR)</th>
                    <th className="border border-black px-2 py-1 text-left">Nama Guru Dilantik</th>
                    <th className="border border-black px-2 py-1 text-center w-24">Beban</th>
                  </tr>
                </thead>
                <tbody>
                  {currentCommitteeGroup.jrPositions.map((jr, idx) => {
                    const unitLabel = extractKokoUnitNameFromItem(jr);
                    return (
                      <tr key={`${jr.id}_${idx}`}>
                        <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                        <td className="border border-black px-2 py-1 font-mono">{jr.kodMySG}</td>
                        <td className="border border-black px-2 py-1 font-semibold">
                          {jr.jawatanRasmi}
                          {unitLabel && (
                            <span className="ml-1 font-bold text-emerald-800">
                              — Unit: {unitLabel}
                            </span>
                          )}
                        </td>
                        <td className="border border-black px-2 py-1">
                          <div className="font-bold uppercase">
                            {jr.assignedTeacherName || 'BELUM DILANTIK'}
                          </div>
                          {Array.isArray(jr.kokoPenasihatBersama) &&
                            jr.kokoPenasihatBersama.length > 0 && (
                              <div className="text-[11px] font-normal mt-0.5">
                                <span className="font-semibold">Penasihat Bersama:</span>{' '}
                                {jr.kokoPenasihatBersama.map((a) => a.teacherName).join(', ')}
                              </div>
                            )}
                        </td>
                        <td className="border border-black px-2 py-1 text-center font-bold">
                          {jr.tahapBeban} ({jr.mataBeban}m)
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Committee Table 2: AJK Members */}
            <div className="space-y-1.5 pt-2">
              <div className="font-bold text-xs uppercase bg-slate-100 px-3 py-1.5 border border-black">
                B. SENARAI AHLI JAWATANKUASA (AJK · 1 MATA BEBAN) —{' '}
                {currentCommitteeGroup.ahliList.length} ORANG GURU
              </div>
              {currentCommitteeGroup.ahliList.length > 0 ? (
                <table className="w-full border-collapse border border-black text-xs">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="border border-black px-2 py-1 text-left w-8">Bil</th>
                      <th className="border border-black px-2 py-1 text-left">
                        Nama Ahli Jawatankuasa (AJK)
                      </th>
                      <th className="border border-black px-2 py-1 text-left w-48">
                        Peranan &amp; Mata Beban
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentCommitteeGroup.ahliList.map((ahli, idx) => (
                      <tr key={`${ahli.teacherId}_${idx}`}>
                        <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                        <td className="border border-black px-2 py-1 font-bold uppercase">
                          {ahli.teacherName}
                        </td>
                        <td className="border border-black px-2 py-1">
                          Ahli Jawatankuasa (1m)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="text-xs italic px-3 py-2 border border-black">
                  Tiada AJK tambahan direkodkan bagi jawatankuasa ini.
                </div>
              )}
            </div>

            <p>
              3. Semoga dengan pelantikan ini, tuan/puan dapat melaksanakan amanah dan
              tanggungjawab secara profesional demi kecemerlangan murid dan sekolah sepanjang Sesi
              Persekolahan {effectiveYear}.
            </p>

            {renderSignatureBlock()}
          </div>
        )}

        {viewMode === 'BATCH_ALL' && (
          <div className="space-y-8">
            {appointedTeachersList.map((teacherRadar, idx) => {
              const isLast = idx === appointedTeachersList.length - 1;
              return (
                <div
                  key={`batch_${teacherRadar.teacherId}_${idx}`}
                  style={{
                    pageBreakAfter: isLast ? 'auto' : 'always',
                    breakAfter: isLast ? 'auto' : 'page',
                  }}
                  className="bg-white text-black rounded-2xl p-10 shadow-2xl max-w-3xl mx-auto space-y-4 text-sm leading-relaxed"
                >
                  {renderTeacherLetterBody(teacherRadar)}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Off-screen batch container so 1-click HTML/PDF download works from ANY tab */}
      <div className="hidden" aria-hidden="true">
        <div id="surat-lantikan-all-teachers-sheet" className="space-y-8">
          {appointedTeachersList.map((teacherRadar, idx) => {
            const isLast = idx === appointedTeachersList.length - 1;
            return (
              <div
                key={`offscreen_batch_${teacherRadar.teacherId}_${idx}`}
                style={{
                  pageBreakAfter: isLast ? 'auto' : 'always',
                  breakAfter: isLast ? 'auto' : 'page',
                }}
                className="bg-white text-black p-10 max-w-3xl mx-auto space-y-4 text-sm leading-relaxed"
              >
                {renderTeacherLetterBody(teacherRadar)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ModuleSuratLantikan;
