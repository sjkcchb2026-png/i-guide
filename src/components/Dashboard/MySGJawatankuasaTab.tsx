import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  ShieldCheck,
  Save,
  RefreshCw,
  Award,
  Search,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Users,
  Copy,
  Calendar,
  X,
  CheckSquare,
  Square,
  Bell,
  Upload,
  Download,
  FileSpreadsheet,
  Building2,
  Briefcase,
  Edit3,
  Trash2,
  Check,
  Link2,
  Layers,
  ScrollText,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  where,
  setDoc,
  deleteDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { PersonnelProfile, UserProfile } from '../../types';
import {
  MySGJawatankuasaItem,
  MySGAhliItem,
  MySGPillar,
  MySGTahapBeban,
  MySGSkpmBucket,
  MYSG_DEFAULT_CATALOG,
  GroupedJKIndukCommittee,
  MySGImportParseResult,
  buildGroupedJKCommittees,
  computeTeacherWorkloadRadar,
  diffMySGCatalogSessions,
  downloadMySGImportTemplateExcel,
  getKokoCategoryFromMysgItem,
  getMySGItemId,
  isKokoUnitPenyelarasItem,
  mergeMissingItemsFromSourceSession,
  mergeMySGCatalogWithSaved,
  normalizeJawatankuasaIndukKey,
  normalizeMySGItemsJKAhli,
  parseMySGWorkbook,
  resolveMySGItemsWithPersonnel,
} from '../../utils/mysgJawatankuasaCatalog';
import { belongsToSchool, scopedDocId } from '../../utils/schoolTenant';
import { deepSanitizeFirestore } from '../../utils/sanitizeFirestore';
import {
  extractKokoUnitNameFromItem,
  hydrateKokoPenasihatBersamaFromFirestore,
  pullKokoCommitteesIntoMySGItems,
  reconcileKokoCategoryAhliFromUnits,
  syncMySGKokoUnitsToKokoCommittees,
} from '../../utils/kokoMysgSync';
import ModuleSuratLantikan, { SuratLantikanMode } from '../AISetiausaha/ModuleSuratLantikan';

interface Props {
  activeSchoolCode: string;
  displaySchoolName: string;
  selectedAcademicYear: string;
  availableYears?: string[];
  onSelectAcademicYear?: (year: string) => void;
  onAddNewAcademicYear?: (year: string) => Promise<void>;
  personnel: PersonnelProfile[];
  currentUser?: UserProfile | null;
  items: MySGJawatankuasaItem[];
  loading?: boolean;
  onItemsChange: (items: MySGJawatankuasaItem[]) => void;
  onSynced?: () => Promise<void>;
  logAuditTrail?: (
    actionType: 'CREATE' | 'UPDATE' | 'DELETE' | 'STATE_CHANGE' | 'AUTHORIZE' | 'IMPORT' | 'ROLLBACK',
    layer: number,
    entityId: string,
    details: string
  ) => Promise<void>;
}

const PILLAR_TABS: { id: 'ALL' | MySGPillar; label: string }[] = [
  { id: 'ALL', label: 'Semua' },
  { id: 'PENTADBIRAN', label: '1. Pentadbiran' },
  { id: 'KURIKULUM', label: '2. Kurikulum' },
  { id: 'HEM', label: '3. HEM' },
  { id: 'KOKURIKULUM', label: '4. Kokurikulum' },
];

async function fetchSavedMySGItemsForYear(
  schoolCode: string,
  year: string
): Promise<MySGJawatankuasaItem[] | null> {
  const resolvedSchoolCode = (schoolCode || 'YCC3404').trim() || 'YCC3404';
  const sourceSlug = (year || '2026').trim().replace(/\//g, '-');
  const mysgPrimaryId = `${resolvedSchoolCode}_${sourceSlug}`;
  const legacyConfigId = `mysg_catalog_${resolvedSchoolCode}_${sourceSlug}`;
  const directGovDocId = `mysg_jawatankuasa_${sourceSlug}`;
  const govDocId = scopedDocId(resolvedSchoolCode, `mysg_jawatankuasa_${sourceSlug}`);

  const [primarySnap, configSnap, directGovSnap, govSnap] = await Promise.all([
    getDoc(doc(db, 'mysg_catalog', mysgPrimaryId)).catch(() => null),
    getDoc(doc(db, 'school_config', legacyConfigId)).catch(() => null),
    getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
    getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
  ]);

  let rawItems: MySGJawatankuasaItem[] | null = null;
  if (
    primarySnap?.exists() &&
    Array.isArray(primarySnap.data()?.items) &&
    primarySnap.data().items.length > 0
  ) {
    rawItems = primarySnap.data().items as MySGJawatankuasaItem[];
  } else if (
    configSnap?.exists() &&
    Array.isArray(configSnap.data()?.items) &&
    configSnap.data().items.length > 0
  ) {
    rawItems = configSnap.data().items as MySGJawatankuasaItem[];
  } else if (
    directGovSnap?.exists() &&
    Array.isArray(directGovSnap.data()?.items) &&
    directGovSnap.data().items.length > 0
  ) {
    rawItems = directGovSnap.data().items as MySGJawatankuasaItem[];
  } else if (
    govSnap?.exists() &&
    Array.isArray(govSnap.data()?.items) &&
    govSnap.data().items.length > 0
  ) {
    rawItems = govSnap.data().items as MySGJawatankuasaItem[];
  } else if (sourceSlug === '2026') {
    const altPrimaryId = `${resolvedSchoolCode}_2026-2027`;
    const altConfigId = `mysg_catalog_${resolvedSchoolCode}_2026-2027`;
    const altDirectGovId = 'mysg_jawatankuasa_2026-2027';
    const altGovId = scopedDocId(resolvedSchoolCode, 'mysg_jawatankuasa_2026-2027');
    const [altPrimarySnap, altConfigSnap, altDirectGovSnap, altSnap] = await Promise.all([
      getDoc(doc(db, 'mysg_catalog', altPrimaryId)).catch(() => null),
      getDoc(doc(db, 'school_config', altConfigId)).catch(() => null),
      getDoc(doc(db, 'school_governance', altDirectGovId)).catch(() => null),
      getDoc(doc(db, 'school_governance', altGovId)).catch(() => null),
    ]);
    if (
      altPrimarySnap?.exists() &&
      Array.isArray(altPrimarySnap.data()?.items) &&
      altPrimarySnap.data().items.length > 0
    ) {
      rawItems = altPrimarySnap.data().items as MySGJawatankuasaItem[];
    } else if (
      altConfigSnap?.exists() &&
      Array.isArray(altConfigSnap.data()?.items) &&
      altConfigSnap.data().items.length > 0
    ) {
      rawItems = altConfigSnap.data().items as MySGJawatankuasaItem[];
    } else if (
      altDirectGovSnap?.exists() &&
      Array.isArray(altDirectGovSnap.data()?.items) &&
      altDirectGovSnap.data().items.length > 0
    ) {
      rawItems = altDirectGovSnap.data().items as MySGJawatankuasaItem[];
    } else if (
      altSnap?.exists() &&
      Array.isArray(altSnap.data()?.items) &&
      altSnap.data().items.length > 0
    ) {
      rawItems = altSnap.data().items as MySGJawatankuasaItem[];
    }
  }

  return rawItems ? mergeMySGCatalogWithSaved(rawItems) : null;
}

export const MySGJawatankuasaTab: React.FC<Props> = ({
  activeSchoolCode,
  displaySchoolName,
  selectedAcademicYear,
  availableYears = ['2026', '2027', '2028'],
  onSelectAcademicYear,
  onAddNewAcademicYear,
  personnel,
  currentUser,
  items,
  loading = false,
  onItemsChange,
  onSynced,
  logAuditTrail,
}) => {
  // Active sub-tab: JR (Jawatan Rasmi & Penyelaras) vs JK (Jawatankuasa Induk & AJK)
  const [activeSubMode, setActiveSubMode] = useState<'JR' | 'JK'>('JR');

  // Shared & JR / JK Filters
  const [pillarFilter, setPillarFilter] = useState<'ALL' | MySGPillar>('ALL');
  const [bebanFilter, setBebanFilter] = useState<'ALL' | MySGTahapBeban>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [cloning, setCloning] = useState<boolean>(false);
  const [pullingKoko, setPullingKoko] = useState<boolean>(false);
  const [syncToMakluman, setSyncToMakluman] = useState<boolean>(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Quick Add Session inline modal state
  const [showAddYearInput, setShowAddYearInput] = useState<boolean>(false);
  const [customYearInput, setCustomYearInput] = useState<string>('');

  // Multi-select Ahli Jawatankuasa (AJK) Modal state (anchored by normalized indukKey)
  const [activeAhliIndukKey, setActiveAhliIndukKey] = useState<string | null>(null);
  const [ahliSearchQuery, setAhliSearchQuery] = useState<string>('');

  // Add custom JR jawatan state
  const [showAddJrForm, setShowAddJrForm] = useState<boolean>(false);
  const [newKod, setNewKod] = useState<string>('');
  const [newPillar, setNewPillar] = useState<MySGPillar>('KURIKULUM');
  const [newInduk, setNewInduk] = useState<string>('');
  const [newJawatan, setNewJawatan] = useState<string>('');
  const [newBeban, setNewBeban] = useState<MySGTahapBeban>('SEDERHANA');
  const [newDeskripsi, setNewDeskripsi] = useState<string>('');

  // Inline Edit JR jawatan state (keyed by unique item.id, NEVER kodMySG)
  const [editingJrId, setEditingJrId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    kodMySG: string;
    pillar: MySGPillar;
    jawatankuasaInduk: string;
    jawatanRasmi: string;
    tahapBeban: MySGTahapBeban;
    deskripsiTugas: string;
  } | null>(null);

  // Import Jawatankuasa Modal & Preview state
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [importSheetUrl, setImportSheetUrl] = useState<string>('');
  const [importingFile, setImportingFile] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSourceFileName, setImportSourceFileName] = useState<string>('');
  const [importParseResult, setImportParseResult] = useState<MySGImportParseResult | null>(null);
  const [importPreviewTab, setImportPreviewTab] = useState<'JR' | 'JK' | 'TAKWIM'>('JR');
  const [syncImportedTakwim, setSyncImportedTakwim] = useState<boolean>(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Jana Surat Lantikan Modal state (3 Modes: TEACHER, COMMITTEE, BATCH_ALL)
  const [showSuratModal, setShowSuratModal] = useState<boolean>(false);
  const [suratModalMode, setSuratModalMode] = useState<SuratLantikanMode>('TEACHER');
  const [suratTargetTeacherKey, setSuratTargetTeacherKey] = useState<string>('');
  const [suratTargetCommitteeKey, setSuratTargetCommitteeKey] = useState<string>('');

  const openSuratLantikanModal = (mode: SuratLantikanMode, targetKey?: string) => {
    setSuratModalMode(mode);
    if (mode === 'TEACHER') {
      setSuratTargetTeacherKey(targetKey || '');
    } else if (mode === 'COMMITTEE') {
      setSuratTargetCommitteeKey(targetKey || '');
    }
    setShowSuratModal(true);
  };

  const effectiveSession = selectedAcademicYear || '2026';
  const isCurrentSession =
    effectiveSession === '2026' || effectiveSession.startsWith('2026');

  // Hydrate missing per-unit `kokoPenasihatBersama` from `koko_committees` once per school+session
  // when viewing older MySG catalog docs saved before per-unit co-advisors were persisted on items.
  const hydratedKokoSessionsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (loading || items.length === 0 || personnel.length === 0) return;
    const sessionKey = `${activeSchoolCode || 'YCC3404'}__${effectiveSession}`;
    if (hydratedKokoSessionsRef.current.has(sessionKey)) return;

    const needsHydration = items.some(
      (it) =>
        isKokoUnitPenyelarasItem(it) &&
        it.kokoPenasihatBersama === undefined &&
        Boolean(it.kokoGroupId || extractKokoUnitNameFromItem(it))
    );
    if (!needsHydration) return;
    hydratedKokoSessionsRef.current.add(sessionKey);

    let cancelled = false;
    hydrateKokoPenasihatBersamaFromFirestore({
      items,
      schoolCode: activeSchoolCode || 'YCC3404',
      academicYear: effectiveSession,
      teachers: personnel.map((p) => ({ id: p.id, name: p.name })),
    }).then((res) => {
      if (!cancelled && res.changed) {
        onItemsChange(res.items);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeSchoolCode, effectiveSession, items, loading, onItemsChange, personnel]);

  // Read-only background load of Sesi 2026 when viewing another session (e.g. 2027)
  // so admins immediately see any missing/extra jawatan vs Sesi 2026 and can restore in 1 click.
  const [source2026Items, setSource2026Items] = useState<MySGJawatankuasaItem[] | null>(null);
  const [loadingSource2026, setLoadingSource2026] = useState<boolean>(false);

  useEffect(() => {
    if (effectiveSession === '2026') {
      setSource2026Items(null);
      setLoadingSource2026(false);
      return;
    }
    let cancelled = false;
    setLoadingSource2026(true);
    fetchSavedMySGItemsForYear(activeSchoolCode || 'YCC3404', '2026')
      .then((res) => {
        if (!cancelled) {
          setSource2026Items(res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSource2026Items(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSource2026(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSchoolCode, effectiveSession]);

  const sessionDiff = useMemo(() => {
    if (effectiveSession === '2026' || !source2026Items) return null;
    return diffMySGCatalogSessions(source2026Items, items);
  }, [effectiveSession, source2026Items, items]);

  const sessionOptions = useMemo(() => {
    const base = ['2026', '2027', '2028'];
    const merged = Array.from(new Set([...base, ...availableYears, effectiveSession])).filter(
      Boolean
    );
    return merged.sort((a, b) => a.localeCompare(b));
  }, [availableYears, effectiveSession]);

  // Grouped & Deduplicated JK Induk committees
  const groupedJKCommittees = useMemo(
    () => buildGroupedJKCommittees(items, personnel),
    [items, personnel]
  );

  // Unified Teacher Workload Radar: JR points (3/2/1m) + JK Pure AJK points (1m/JK)
  const radarList = useMemo(
    () => computeTeacherWorkloadRadar(items, personnel),
    [items, personnel]
  );

  const totalPenyelarasAssigned = useMemo(
    () => items.filter((i) => Boolean(i.assignedTeacherId || i.assignedTeacherName)).length,
    [items]
  );

  const totalAhliAssigned = useMemo(
    () => groupedJKCommittees.reduce((acc, g) => acc + g.ahliList.length, 0),
    [groupedJKCommittees]
  );

  // Filtered JR positions for Sub-tab 1
  const filteredJrItems = useMemo(() => {
    return items.filter((item) => {
      if (pillarFilter !== 'ALL' && item.pillar !== pillarFilter) return false;
      if (bebanFilter !== 'ALL' && item.tahapBeban !== bebanFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const coMatch = (item.kokoPenasihatBersama || []).some((co) =>
          (co.teacherName || '').toLowerCase().includes(q)
        );
        return (
          item.kodMySG.toLowerCase().includes(q) ||
          item.jawatankuasaInduk.toLowerCase().includes(q) ||
          item.jawatanRasmi.toLowerCase().includes(q) ||
          (item.kokoUnitName || '').toLowerCase().includes(q) ||
          (item.deskripsiTugas || '').toLowerCase().includes(q) ||
          (item.skpmStandardRef || '').toLowerCase().includes(q) ||
          (item.assignedTeacherName || '').toLowerCase().includes(q) ||
          coMatch
        );
      }
      return true;
    });
  }, [items, pillarFilter, bebanFilter, searchQuery]);

  // Filtered JK Induk committees for Sub-tab 2
  const filteredJkCommittees = useMemo(() => {
    return groupedJKCommittees.filter((group) => {
      if (pillarFilter !== 'ALL' && group.pillar !== pillarFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const jrMatch = group.jrPositions.some(
          (jr) =>
            jr.jawatanRasmi.toLowerCase().includes(q) ||
            jr.kodMySG.toLowerCase().includes(q) ||
            (jr.assignedTeacherName || '').toLowerCase().includes(q) ||
            (jr.kokoPenasihatBersama || []).some((co) =>
              (co.teacherName || '').toLowerCase().includes(q)
            )
        );
        const ahliMatch = group.ahliList.some((a) =>
          (a.teacherName || '').toLowerCase().includes(q)
        );
        return (
          group.jawatankuasaInduk.toLowerCase().includes(q) ||
          jrMatch ||
          ahliMatch
        );
      }
      return true;
    });
  }, [groupedJKCommittees, pillarFilter, searchQuery]);

  // Distinct Jawatankuasa Induk names for autocomplete when creating/editing JR
  const distinctIndukNames = useMemo(
    () => Array.from(new Set(groupedJKCommittees.map((g) => g.jawatankuasaInduk))),
    [groupedJKCommittees]
  );

  // Assign teacher to a JR position by unique itemId & automatically remove that teacher from AJK / Penasihat Bersama
  const handleAssignJrTeacher = (itemId: string, teacherId: string) => {
    const matchedTeacher = personnel.find((p) => p.id === teacherId);
    const assignedName = matchedTeacher ? matchedTeacher.name.toUpperCase() : '';
    let affectedKokoCategory: 'uniform' | 'club' | 'sport' | null = null;

    const updated = items.map((it, idx) => {
      if (getMySGItemId(it, idx) !== itemId) return it;
      const isKokoUnit = isKokoUnitPenyelarasItem(it);
      if (isKokoUnit) {
        affectedKokoCategory = getKokoCategoryFromMysgItem(it);
      }
      const nextCo = Array.isArray(it.kokoPenasihatBersama)
        ? it.kokoPenasihatBersama.filter(
            (co) =>
              (!teacherId || co.teacherId !== teacherId) &&
              (!assignedName || co.teacherName.toUpperCase() !== assignedName)
          )
        : undefined;

      return {
        ...it,
        id: getMySGItemId(it, idx),
        assignedTeacherId: teacherId,
        assignedTeacherName: assignedName,
        ...(nextCo !== undefined ? { kokoPenasihatBersama: nextCo } : {}),
      };
    });

    if (affectedKokoCategory) {
      onItemsChange(reconcileKokoCategoryAhliFromUnits(updated, affectedKokoCategory));
      return;
    }
    // Normalize so if this teacher was previously an AJK in this same JK Induk, they are auto-filtered out
    onItemsChange(normalizeMySGItemsJKAhli(updated));
  };

  // Assign or clear Penasihat Bersama (slot 0 = Penasihat Bersama 1, slot 1 = Penasihat Bersama 2) on a Kokurikulum unit row
  const handleAssignKokoCoAdvisor = (itemId: string, slotIndex: number, teacherId: string) => {
    const matchedTeacher = personnel.find((p) => p.id === teacherId);
    const nextName = matchedTeacher ? matchedTeacher.name.toUpperCase() : '';
    let affectedCategory: 'uniform' | 'club' | 'sport' | null = null;

    const updated = items.map((it, idx) => {
      if (getMySGItemId(it, idx) !== itemId) return it;
      affectedCategory = getKokoCategoryFromMysgItem(it);

      const ketuaId = String(it.assignedTeacherId || '').trim();
      const ketuaName = String(it.assignedTeacherName || '').trim().toUpperCase();
      const currentCo = Array.isArray(it.kokoPenasihatBersama)
        ? [...it.kokoPenasihatBersama]
        : [];

      if (!teacherId || !nextName) {
        if (slotIndex >= 0 && slotIndex < currentCo.length) {
          currentCo.splice(slotIndex, 1);
        }
      } else {
        if ((ketuaId && teacherId === ketuaId) || (ketuaName && nextName === ketuaName)) {
          return it;
        }
        // Build slot list preserving order while preventing duplicates across slots
        const nextEntry: MySGAhliItem = { teacherId, teacherName: nextName };
        const filteredOthers = currentCo.filter(
          (co, cIdx) =>
            cIdx !== slotIndex &&
            co.teacherId !== teacherId &&
            co.teacherName.toUpperCase() !== nextName
        );
        const insertAt = Math.min(slotIndex, filteredOthers.length);
        filteredOthers.splice(insertAt, 0, nextEntry);
        currentCo.splice(0, currentCo.length, ...filteredOthers);
      }

      return {
        ...it,
        id: getMySGItemId(it, idx),
        kokoPenasihatBersama: currentCo,
      };
    });

    if (affectedCategory) {
      onItemsChange(reconcileKokoCategoryAhliFromUnits(updated, affectedCategory));
      return;
    }
    onItemsChange(normalizeMySGItemsJKAhli(updated));
  };

  const handleChangeBeban = (itemId: string, tahap: MySGTahapBeban) => {
    const mata = tahap === 'BERAT' ? 3 : tahap === 'SEDERHANA' ? 2 : 1;
    const updated = items.map((it, idx) =>
      getMySGItemId(it, idx) === itemId
        ? { ...it, id: getMySGItemId(it, idx), tahapBeban: tahap, mataBeban: mata }
        : it
    );
    onItemsChange(updated);
  };

  const handleStartEditJr = (item: MySGJawatankuasaItem, fallbackIdx: number) => {
    setEditingJrId(getMySGItemId(item, fallbackIdx));
    setEditDraft({
      kodMySG: item.kodMySG,
      pillar: item.pillar,
      jawatankuasaInduk: item.jawatankuasaInduk,
      jawatanRasmi: item.jawatanRasmi,
      tahapBeban: item.tahapBeban,
      deskripsiTugas: item.deskripsiTugas || item.skpmStandardRef || '',
    });
  };

  const handleSaveEditJr = (targetItemId: string) => {
    if (!editDraft || !editDraft.jawatankuasaInduk.trim() || !editDraft.jawatanRasmi.trim()) {
      return;
    }
    const mata =
      editDraft.tahapBeban === 'BERAT' ? 3 : editDraft.tahapBeban === 'SEDERHANA' ? 2 : 1;
    const skpmBucket: MySGSkpmBucket =
      editDraft.pillar === 'PENTADBIRAN'
        ? 'Std 1 & 2'
        : editDraft.pillar === 'KURIKULUM'
        ? 'Std 3.1'
        : editDraft.pillar === 'KOKURIKULUM'
        ? 'Std 3.2'
        : 'Std 3.3';

    const updated = items.map((it, idx) =>
      getMySGItemId(it, idx) === targetItemId
        ? {
            ...it,
            id: `${editDraft.pillar}_${idx + 1}_${editDraft.jawatanRasmi.trim()}`,
            kodMySG: editDraft.kodMySG.trim().toUpperCase() || it.kodMySG,
            pillar: editDraft.pillar,
            jawatankuasaInduk: editDraft.jawatankuasaInduk.trim(),
            jawatanRasmi: editDraft.jawatanRasmi.trim(),
            tahapBeban: editDraft.tahapBeban,
            mataBeban: mata,
            skpmBucket,
            deskripsiTugas: editDraft.deskripsiTugas.trim(),
            skpmStandardRef:
              editDraft.deskripsiTugas.trim() ||
              `SKPM ${skpmBucket} — ${editDraft.jawatankuasaInduk.trim()}`,
          }
        : it
    );
    onItemsChange(normalizeMySGItemsJKAhli(updated));
    setEditingJrId(null);
    setEditDraft(null);
  };

  const handleDeleteJrItem = (targetItemId: string) => {
    const targetIdx = items.findIndex((i, idx) => getMySGItemId(i, idx) === targetItemId);
    if (targetIdx === -1) return;
    const target = items[targetIdx];
    // Preserve committee AJKs on remaining items of the same JK Induk before removing
    const targetGroup = groupedJKCommittees.find(
      (g) => g.indukKey === normalizeJawatankuasaIndukKey(target.jawatankuasaInduk)
    );
    const remaining = items.filter((i, idx) => getMySGItemId(i, idx) !== targetItemId);
    if (targetGroup && targetGroup.ahliList.length > 0) {
      const nextSibling = remaining.find(
        (i) => normalizeJawatankuasaIndukKey(i.jawatankuasaInduk) === targetGroup.indukKey
      );
      if (nextSibling) {
        nextSibling.ahliList = targetGroup.ahliList;
      }
    }
    onItemsChange(normalizeMySGItemsJKAhli(remaining));
  };

  const handleAddCustomJrItem = () => {
    if (!newInduk.trim() || !newJawatan.trim()) return;
    const code = (
      newKod.trim() || `JR-${newPillar.slice(0, 4)}-${Date.now().toString().slice(-4)}`
    ).toUpperCase();
    const mata = newBeban === 'BERAT' ? 3 : newBeban === 'SEDERHANA' ? 2 : 1;
    const skpmBucket: MySGSkpmBucket =
      newPillar === 'PENTADBIRAN'
        ? 'Std 1 & 2'
        : newPillar === 'KURIKULUM'
        ? 'Std 3.1'
        : newPillar === 'KOKURIKULUM'
        ? 'Std 3.2'
        : 'Std 3.3';

    const rowNumber = items.length + 1;
    const cleanJawatan = newJawatan.trim();
    const nextItem: MySGJawatankuasaItem = {
      id: `${newPillar}_${rowNumber}_${cleanJawatan}`,
      kodMySG: code,
      pillar: newPillar,
      jawatankuasaInduk: newInduk.trim(),
      jawatanRasmi: cleanJawatan,
      tahapBeban: newBeban,
      mataBeban: mata,
      skpmBucket,
      skpmStandardRef:
        newDeskripsi.trim() || `SKPM ${skpmBucket} — ${newInduk.trim()}`,
      deskripsiTugas: newDeskripsi.trim(),
      assignedTeacherId: '',
      assignedTeacherName: '',
      ahliList: [],
    };

    onItemsChange(normalizeMySGItemsJKAhli([...items, nextItem]));
    setNewKod('');
    setNewInduk('');
    setNewJawatan('');
    setNewDeskripsi('');
    setShowAddJrForm(false);
  };

  // JK Sub-tab: Toggle AJK member for a specific Jawatankuasa Induk group
  const updateGroupAhliList = (indukKey: string, nextAhliList: MySGAhliItem[]) => {
    let assignedToPrimary = false;
    const updated = items.map((it) => {
      if (normalizeJawatankuasaIndukKey(it.jawatankuasaInduk) !== indukKey) {
        return it;
      }
      if (!assignedToPrimary) {
        assignedToPrimary = true;
        return { ...it, ahliList: nextAhliList };
      }
      return { ...it, ahliList: [] };
    });
    onItemsChange(normalizeMySGItemsJKAhli(updated));
  };

  const handleToggleJkAhliMember = (group: GroupedJKIndukCommittee, teacher: PersonnelProfile) => {
    const tId = teacher.id;
    const tName = (teacher.name || '').toUpperCase();

    // Prevent adding if teacher is already Setiausaha / Penyelaras / Ketua in this JK Induk
    const isAlreadyJrInGroup = group.appointedJrTeachers.some(
      (jr) => jr.teacherId === tId || (tName && jr.teacherName.toUpperCase() === tName)
    );
    if (isAlreadyJrInGroup) return;

    const currentAhli = [...group.ahliList];
    const existsIdx = currentAhli.findIndex(
      (a) => a.teacherId === tId || a.teacherName.toUpperCase() === tName
    );
    if (existsIdx >= 0) {
      currentAhli.splice(existsIdx, 1);
    } else {
      currentAhli.push({ teacherId: tId, teacherName: tName });
    }
    updateGroupAhliList(group.indukKey, currentAhli);
  };

  const handleRemoveJkAhliMember = (group: GroupedJKIndukCommittee, teacherIdOrName: string) => {
    const filtered = group.ahliList.filter(
      (a) => a.teacherId !== teacherIdOrName && a.teacherName !== teacherIdOrName
    );
    updateGroupAhliList(group.indukKey, filtered);
  };

  const handleSelectAllJkAhliInModal = (group: GroupedJKIndukCommittee, selectAll: boolean) => {
    if (!selectAll) {
      updateGroupAhliList(group.indukKey, []);
      return;
    }
    const jrIds = new Set(group.appointedJrTeachers.map((t) => t.teacherId).filter(Boolean));
    const jrNames = new Set(
      group.appointedJrTeachers.map((t) => t.teacherName.toUpperCase()).filter(Boolean)
    );

    const eligibleAhli: MySGAhliItem[] = personnel
      .filter((p) => {
        const pName = (p.name || '').toUpperCase();
        return !jrIds.has(p.id) && !jrNames.has(pName);
      })
      .map((p) => ({
        teacherId: p.id,
        teacherName: (p.name || '').toUpperCase(),
      }));

    updateGroupAhliList(group.indukKey, eligibleAhli);
  };

  // ============================================================================
  // IMPORT JAWATANKUASA (.XLSX / .CSV / GOOGLE SHEETS)
  // ============================================================================
  const handleFileUploadImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingFile(true);
    setImportError(null);
    setImportSourceFileName(file.name);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const parsed = parseMySGWorkbook(workbook, personnel, effectiveSession);

      if (parsed.jrItems.length === 0) {
        setImportError(
          'Tiada rekod Jawatan Rasmi (JR) atau Jawatankuasa Induk (JK) ditemui dalam fail ini. Sila pastikan fail mempunyai lajur "Jawatankuasa Induk" dan "Jawatan Rasmi".'
        );
      } else {
        setImportParseResult(parsed);
        setImportPreviewTab('JR');
      }
    } catch (err: any) {
      setImportError(`Gagal membaca fail Excel/CSV: ${err?.message || 'Format tidak sah'}`);
    } finally {
      setImportingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGoogleSheetsImport = async () => {
    const url = importSheetUrl.trim();
    if (!url) return;
    setImportingFile(true);
    setImportError(null);

    try {
      const match = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
      if (!match) {
        throw new Error('Pautan Google Sheets tidak sah. Sila tampal URL penuh Google Sheets.');
      }
      const sheetId = match[1];
      const exportXlsxUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
      const response = await fetch(exportXlsxUrl);
      if (!response.ok) {
        throw new Error(
          'Tidak dapat memuat turun Google Sheets. Pastikan akses ditetapkan kepada "Anyone with the link can view".'
        );
      }
      const arrayBuffer = await response.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const parsed = parseMySGWorkbook(workbook, personnel, effectiveSession);

      if (parsed.jrItems.length === 0) {
        throw new Error('Tiada rekod Jawatan Rasmi (JR) ditemui dalam Google Sheets tersebut.');
      }
      setImportSourceFileName(`Google Sheets (${sheetId.slice(0, 8)}...)`);
      setImportParseResult(parsed);
      setImportPreviewTab('JR');
    } catch (err: any) {
      setImportError(err?.message || 'Gagal menarik data daripada Google Sheets.');
    } finally {
      setImportingFile(false);
    }
  };

  const syncImportedTakwimToFirestore = async (
    result: MySGImportParseResult
  ): Promise<number> => {
    if (!syncImportedTakwim || result.takwimReminders.length === 0) return 0;
    try {
      const aySlug = effectiveSession.replace(/\//g, '-');
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);

      result.takwimReminders.forEach((rem, idx) => {
        const docId = scopedDocId(
          activeSchoolCode,
          `makluman_takwim_mysg_${aySlug}_${idx + 1}`
        );
        batch.set(
          doc(db, 'makluman_tasks', docId),
          deepSanitizeFirestore({
            id: docId,
            schoolCode: activeSchoolCode,
            academicYear: effectiveSession,
            title: `[Sesi ${effectiveSession}] ${rem.title}`,
            description: `Jawatankuasa: ${rem.jawatankuasaInduk} · Tindakan: ${rem.tindakanLabel}`,
            domain: rem.pillar,
            category: 'MESYUARAT',
            source: 'MYSG_TAKWIM_IMPORT',
            jawatankuasaInduk: rem.jawatankuasaInduk,
            tindakanLabel: rem.tindakanLabel,
            dueDate: rem.dueDate,
            priority: rem.priority,
            status: 'PENDING',
            updatedAt: nowIso,
          }),
          { merge: true }
        );
      });
      await batch.commit();
      return result.takwimReminders.length;
    } catch (e) {
      console.warn('Sync Takwim Peringatan Sistem notice:', e);
      return 0;
    }
  };

  const handleConfirmImport = async (mode: 'CATALOG_ONLY' | 'REPLACE_ALL') => {
    if (!importParseResult) return;

    let nextItems: MySGJawatankuasaItem[] = [];

    if (mode === 'REPLACE_ALL') {
      // Full batch overwrite using imported JR & JK catalog items, while ensuring canonical single-subject Panitia & structural slots remain intact
      nextItems = mergeMySGCatalogWithSaved(importParseResult.jrItems);
    } else {
      // Kemas Kini Katalog Sahaja: Update JR/JK catalog structure while preserving existing teacher & AJK appointments
      // NEVER match by kodMySG alone because multiple positions share JR13/PR08, JR16/PR01, JR12, PM01!
      const existingById = new Map<string, MySGJawatankuasaItem>();
      const existingByComposite = new Map<string, MySGJawatankuasaItem>();
      const existingGroupAhliByInduk = new Map<string, MySGAhliItem[]>();

      groupedJKCommittees.forEach((g) => {
        if (g.ahliList.length > 0) {
          existingGroupAhliByInduk.set(g.indukKey, g.ahliList);
        }
      });

      items.forEach((it, idx) => {
        existingById.set(getMySGItemId(it, idx), it);
        const compKey = `${it.pillar}__${normalizeJawatankuasaIndukKey(
          it.jawatankuasaInduk
        )}__${it.jawatanRasmi.toUpperCase().trim()}`;
        existingByComposite.set(compKey, it);
      });

      const merged = importParseResult.jrItems.map((imported, idx) => {
        const importedId = getMySGItemId(imported, idx);
        const compKey = `${imported.pillar}__${normalizeJawatankuasaIndukKey(
          imported.jawatankuasaInduk
        )}__${imported.jawatanRasmi.toUpperCase().trim()}`;
        const prev = existingById.get(importedId) || existingByComposite.get(compKey);
        const indukKey = normalizeJawatankuasaIndukKey(imported.jawatankuasaInduk);
        const prevAhli = existingGroupAhliByInduk.get(indukKey) || [];

        return {
          ...imported,
          id: importedId,
          assignedTeacherId: prev?.assignedTeacherId || imported.assignedTeacherId || '',
          assignedTeacherName: prev?.assignedTeacherName || imported.assignedTeacherName || '',
          ahliList: prevAhli.length > 0 ? prevAhli : imported.ahliList || [],
        };
      });

      nextItems = mergeMySGCatalogWithSaved(merged);
    }

    onItemsChange(nextItems);
    const syncedTakwimCount = await syncImportedTakwimToFirestore(importParseResult);

    if (logAuditTrail) {
      await logAuditTrail(
        'IMPORT',
        3,
        `${activeSchoolCode}_${effectiveSession}`,
        `Import Jawatankuasa MySG (${mode === 'REPLACE_ALL' ? 'Ganti Semua' : 'Kemas Kini Katalog Sahaja'}): ${nextItems.length} JR, ${importParseResult.groupedJK.length} JK Induk, ${syncedTakwimCount} Takwim Peringatan`
      );
    }

    const jrAssigned = nextItems.filter((i) => Boolean(i.assignedTeacherId)).length;
    setBanner({
      type: 'success',
      text: `📥 Berjaya mengimport ${nextItems.length} Jawatan Rasmi (JR) & ${
        importParseResult.groupedJK.length
      } Jawatankuasa Induk (JK) (${
        mode === 'REPLACE_ALL' ? 'Ganti Semua' : 'Kemas Kini Katalog Sahaja'
      } · ${jrAssigned} guru dipadankan${
        syncedTakwimCount > 0 ? ` · ${syncedTakwimCount} Takwim Peringatan diselaraskan` : ''
      }). Sila klik "Simpan & Segerak 4-Arah" untuk menyimpan ke pangkalan data.`,
    });

    setShowImportModal(false);
    setImportParseResult(null);
  };

  // Clone from Sesi 2026 (or previous year) into current selectedAcademicYear
  const handleCloneFromPreviousSession = async (sourceYear: string = '2026') => {
    setCloning(true);
    setBanner(null);
    try {
      const resolvedSchoolCode = (activeSchoolCode || 'YCC3404').trim() || 'YCC3404';
      const clonedMerged = await fetchSavedMySGItemsForYear(resolvedSchoolCode, sourceYear);

      if (!clonedMerged || clonedMerged.length === 0) {
        setBanner({
          type: 'error',
          text: `Tiada rekod lantikan ditemui dalam Sesi ${sourceYear} untuk disalin. Sila pastikan Sesi ${sourceYear} telah disimpan.`,
        });
        setCloning(false);
        return;
      }

      onItemsChange(clonedMerged);

      const pCount = clonedMerged.filter((i) => i.assignedTeacherId).length;
      const aCount = buildGroupedJKCommittees(clonedMerged).reduce(
        (acc, g) => acc + g.ahliList.length,
        0
      );

      setBanner({
        type: 'info',
        text: `📋 Berjaya menyalin ${pCount} lantikan JR (Penyelaras/Setiausaha) & ${aCount} keahlian JK (AJK) dari Sesi ${sourceYear} ke draf Sesi ${effectiveSession}! Sila klik "Simpan & Segerak 4-Arah".`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: `Gagal menyalin lantikan dari Sesi ${sourceYear}: ${err?.message || 'Ralat tidak diketahui'}`,
      });
    } finally {
      setCloning(false);
    }
  };

  const handleRestoreMissingFrom2026 = () => {
    if (!source2026Items || !sessionDiff || sessionDiff.missingInTarget.length === 0) return;
    const { items: restoredItems, addedCount } = mergeMissingItemsFromSourceSession(
      source2026Items,
      items,
      { preserveSourceAssignments: true }
    );
    onItemsChange(restoredItems);
    setBanner({
      type: 'info',
      text: `✅ Berjaya memulihkan ${addedCount} Jawatan Rasmi (JR) daripada Sesi 2026 ke draf Sesi ${effectiveSession}! Sila klik "Simpan & Segerak 4-Arah" untuk menyimpan ke pangkalan data.`,
    });
  };

  const handlePullFromKokurikulum = async () => {
    setPullingKoko(true);
    setBanner(null);
    try {
      const res = await pullKokoCommitteesIntoMySGItems({
        items,
        schoolCode: activeSchoolCode || 'YCC3404',
        academicYear: effectiveSession,
        teachers: personnel.map((p) => ({ id: p.id, name: p.name })),
      });
      if (res.ok) {
        onItemsChange(res.items);
      }
      setBanner({
        type: res.ok ? 'info' : 'error',
        text: res.message,
      });
    } finally {
      setPullingKoko(false);
    }
  };

  const handleSaveAndSyncAll = async () => {
    setSaving(true);
    setBanner(null);
    try {
      const resolvedSchoolCode = (activeSchoolCode || 'YCC3404').trim() || 'YCC3404';
      const ay = (effectiveSession || '2026').trim();
      const aySlug = ay.replace(/\//g, '-');
      const mysgPrimaryDocId = `${resolvedSchoolCode}_${aySlug}`;
      const legacyConfigDocId = `mysg_catalog_${resolvedSchoolCode}_${aySlug}`;
      const directGovDocId = `mysg_jawatankuasa_${aySlug}`;
      const govDocId = scopedDocId(resolvedSchoolCode, `mysg_jawatankuasa_${aySlug}`);
      const nowIso = new Date().toISOString();

      // 0. Lock latest normalized form state in parent memory immediately with canonical personnel names
      const normalizedItems = resolveMySGItemsWithPersonnel(
        normalizeMySGItemsJKAhli(items),
        personnel
      );
      onItemsChange(normalizedItems);

      const payload = deepSanitizeFirestore({
        id: mysgPrimaryDocId,
        schoolCode: 'YCC3404',
        academicYear: ay,
        sesi: aySlug,
        type: 'MYSG_JAWATANKUASA_V5',
        items: normalizedItems,
        updatedBy: currentUser?.email || currentUser?.uid || 'admin',
        updatedAt: nowIso,
      });

      // 1. Overwrite full document (no old array merge) into `mysg_catalog`, `school_config`, and `school_governance`
      await setDoc(doc(db, 'mysg_catalog', mysgPrimaryDocId), payload);

      await Promise.all([
        setDoc(doc(db, 'school_config', legacyConfigDocId), {
          ...payload,
          id: legacyConfigDocId,
          schoolCode: 'YCC3404',
        }),
        setDoc(doc(db, 'school_governance', directGovDocId), {
          ...payload,
          id: directGovDocId,
          schoolCode: 'YCC3404',
        }),
        setDoc(doc(db, 'school_governance', govDocId), {
          ...payload,
          id: govDocId,
          schoolCode: 'YCC3404',
        }),
      ]);

      // 1B. Force read from Firestore server to lock UI to the exact server-saved items
      const serverSnap = await getDocFromServer(doc(db, 'mysg_catalog', mysgPrimaryDocId));
      const serverItems =
        serverSnap.exists() &&
        Array.isArray(serverSnap.data()?.items) &&
        serverSnap.data().items.length > 0
          ? (serverSnap.data().items as MySGJawatankuasaItem[])
          : normalizedItems;
      const lockedServerItems = mergeMySGCatalogWithSaved(serverItems);
      onItemsChange(lockedServerItems);

      // 2. Sync to `governance_assignments` strictly scoped to `academicYear === ay` & `schoolCode`
      try {
        const oldGovQuery = query(
          collection(db, 'governance_assignments'),
          where('academicYear', '==', ay)
        );
        const oldGovSnap = await getDocs(oldGovQuery);
        const oldMySGDocs = oldGovSnap.docs.filter((d) => {
          const data = d.data() as any;
          return (
            belongsToSchool(data, resolvedSchoolCode) &&
            (data.sourceModule === 'MYSG_JAWATANKUASA' || d.id.includes('_MYSG_'))
          );
        });
        await Promise.all(oldMySGDocs.map((d) => deleteDoc(d.ref).catch(() => null)));

        const govBatch = writeBatch(db);
        lockedServerItems.forEach((it, idx) => {
          const uniqueItemKey = getMySGItemId(it, idx).replace(/[^a-zA-Z0-9_-]/g, '_');

          // 2A: JR — Jawatan Rasmi & Penyelaras (Berat=3m, Sederhana=2m, Ringan=1m)
          if (it.assignedTeacherId && it.assignedTeacherName) {
            const gaId = scopedDocId(
              resolvedSchoolCode,
              `${aySlug}_MYSG_${uniqueItemKey}_PENYELARAS_${it.assignedTeacherId}`
            );
            const isSecretary =
              it.jawatanRasmi.toUpperCase().includes('SETIAUSAHA') ||
              it.kodMySG.includes('-SU-');
            const isChair =
              it.jawatanRasmi.toUpperCase().includes('KETUA') ||
              it.kodMySG.includes('-KP-');

            const unitName = extractKokoUnitNameFromItem(it);
            const entitySuffix = unitName ? ` — Unit: ${unitName}` : '';

            govBatch.set(
              doc(db, 'governance_assignments', gaId),
              deepSanitizeFirestore({
                id: gaId,
                schoolCode: resolvedSchoolCode,
                academicYear: ay,
                sourceModule: 'MYSG_JAWATANKUASA',
                mysgItemId: getMySGItemId(it, idx),
                kodMySG: it.kodMySG,
                pillar: it.pillar,
                personnelId: it.assignedTeacherId,
                personnelName: it.assignedTeacherName.toUpperCase(),
                governanceType: 'COORDINATOR',
                entityName: `${it.jawatanRasmi}${entitySuffix} (${it.jawatankuasaInduk})`,
                jawatankuasaInduk: it.jawatankuasaInduk,
                jawatanRasmi: it.jawatanRasmi,
                role: isSecretary ? 'SECRETARY' : isChair ? 'CHAIR' : 'COORDINATOR_LEAD',
                raciRole: 'R',
                mataBeban: it.mataBeban,
                tahapBeban: it.tahapBeban,
                effectiveDate: `${ay.slice(0, 4)}-01-01`,
                status: 'ACTIVE',
                updatedAt: nowIso,
              })
            );
          }

          // 2B: JK — Ahli Jawatankuasa (AJK) — 1 Mata Beban per unique Jawatankuasa Induk
          if (Array.isArray(it.ahliList)) {
            const indukSlug = normalizeJawatankuasaIndukKey(it.jawatankuasaInduk).replace(
              /[^a-zA-Z0-9_-]/g,
              '_'
            );
            it.ahliList.forEach((ahli) => {
              if (!ahli.teacherId && !ahli.teacherName) return;
              const cleanId = ahli.teacherId || ahli.teacherName.replace(/\s+/g, '_');
              const gaAhliId = scopedDocId(
                resolvedSchoolCode,
                `${aySlug}_MYSG_JK_${indukSlug}_AHLI_${cleanId}`
              );
              govBatch.set(
                doc(db, 'governance_assignments', gaAhliId),
                deepSanitizeFirestore({
                  id: gaAhliId,
                  schoolCode: resolvedSchoolCode,
                  academicYear: ay,
                  sourceModule: 'MYSG_JAWATANKUASA',
                  kodMySG: it.kodMySG,
                  pillar: it.pillar,
                  personnelId: ahli.teacherId,
                  personnelName: ahli.teacherName.toUpperCase(),
                  governanceType: 'COMMITTEE',
                  entityName: `AJK ${it.jawatankuasaInduk}`,
                  jawatankuasaInduk: it.jawatankuasaInduk,
                  jawatanRasmi: `Ahli Jawatankuasa (${it.jawatankuasaInduk})`,
                  role: 'COMMITTEE_MEMBER',
                  raciRole: 'C',
                  mataBeban: 1,
                  tahapBeban: 'RINGAN',
                  effectiveDate: `${ay.slice(0, 4)}-01-01`,
                  status: 'ACTIVE',
                  updatedAt: nowIso,
                })
              );
            });
          }
        });
        await govBatch.commit();
      } catch (govErr) {
        console.warn('Sync governance_assignments notice:', govErr);
      }

      // 3. Sync teacher workload summaries into existing personnel docs (with schoolCode)
      try {
        const knownPersonnelIds = new Set(personnel.map((p) => p.id).filter(Boolean));
        const pBatch = writeBatch(db);
        radarList.forEach((r) => {
          if (r.teacherId && knownPersonnelIds.has(r.teacherId)) {
            const penyelarasTitles = r.positions.map((p) => {
              const unitName = extractKokoUnitNameFromItem(p);
              return `${p.jawatanRasmi}${unitName ? ` — Unit: ${unitName}` : ''} (${p.jawatankuasaInduk})`;
            });
            const ahliTitles = r.ahliPositions.map(
              (p) => `AJK ${p.jawatankuasaInduk}`
            );
            const sessionSummary = {
              totalMata: r.totalMata,
              jrMata: r.jrMata,
              positionCount: r.positionCount,
              ahliCount: r.ahliCount,
              penyelarasPositions: penyelarasTitles,
              ahliPositions: ahliTitles,
              updatedAt: nowIso,
            };

            const updatePayload: Record<string, any> = {
              schoolCode: resolvedSchoolCode,
              [`mysgBySession.${aySlug}`]: sessionSummary,
            };

            if (isCurrentSession) {
              updatePayload.mataBebanMySG = r.totalMata;
              updatePayload.mysgPositionCount = r.positionCount;
              updatePayload.mysgAhliCount = r.ahliCount;
              updatePayload.committees = [...penyelarasTitles, ...ahliTitles];
            }

            pBatch.set(
              doc(db, 'personnel', r.teacherId),
              deepSanitizeFirestore(updatePayload),
              { merge: true }
            );
          }
        });
        await pBatch.commit();
      } catch (pErr) {
        console.warn('Sync personnel workload radar notice:', pErr);
      }

      // 4. Optional Sync to `makluman_tasks` tagged strictly with `academicYear: ay` & `schoolCode`
      if (syncToMakluman) {
        try {
          const mBatch = writeBatch(db);
          lockedServerItems.forEach((it, idx) => {
            if (!it.assignedTeacherId || it.tahapBeban !== 'BERAT') return;
            const uniqueItemKey = getMySGItemId(it, idx).replace(/[^a-zA-Z0-9_-]/g, '_');
            const taskDocId = scopedDocId(
              resolvedSchoolCode,
              `makluman_mysg_${aySlug}_${uniqueItemKey}`
            );
            const group = groupedJKCommittees.find(
              (g) => g.indukKey === normalizeJawatankuasaIndukKey(it.jawatankuasaInduk)
            );
            const groupAhli = group ? group.ahliList : it.ahliList || [];

            mBatch.set(
              doc(db, 'makluman_tasks', taskDocId),
              deepSanitizeFirestore({
                id: taskDocId,
                schoolCode: resolvedSchoolCode,
                academicYear: ay,
                title: `[Sesi ${ay}] Mesyuarat & Pelaporan ${it.jawatankuasaInduk} (${it.jawatanRasmi})`,
                category: it.pillar,
                mysgItemId: getMySGItemId(it, idx),
                kodMySG: it.kodMySG,
                jawatankuasaInduk: it.jawatankuasaInduk,
                jawatanRasmi: it.jawatanRasmi,
                assignedTeacherId: it.assignedTeacherId,
                assignedTeacherName: it.assignedTeacherName,
                ahliList: groupAhli,
                invitedTeachers: [
                  ...(group
                    ? group.appointedJrTeachers.map((jr) => ({
                        teacherId: jr.teacherId,
                        teacherName: jr.teacherName,
                        committeeRole: jr.jawatanRasmi,
                      }))
                    : []),
                  ...groupAhli.map((a) => ({
                    teacherId: a.teacherId,
                    teacherName: a.teacherName,
                    committeeRole: 'Ahli Jawatankuasa (AJK)',
                  })),
                ],
                dueDate: it.customDueDate || `${ay.slice(0, 4)}-03-31`,
                status: 'PENDING',
                updatedAt: nowIso,
              }),
              { merge: true }
            );
          });
          await mBatch.commit();
        } catch (mErr) {
          console.warn('Makluman sync notice:', mErr);
        }
      }

      if (logAuditTrail) {
        await logAuditTrail(
          'UPDATE',
          3,
          mysgPrimaryDocId,
          `Simpan & Segerak 4-Arah Katalog JR & JK MySG Sesi ${ay} (${lockedServerItems.length} Jawatan Katalog, ${totalPenyelarasAssigned} JR, ${groupedJKCommittees.length} JK Induk, ${totalAhliAssigned} AJK)`
        ).catch(() => null);
      }

      // 5. Reverse-sync Kokurikulum unit Ketua & Penasihat Bersama back to `koko_committees`
      await syncMySGKokoUnitsToKokoCommittees({
        items: lockedServerItems,
        schoolCode: resolvedSchoolCode,
        academicYear: ay,
      }).catch(() => 0);

      if (onSynced) {
        await onSynced().catch(() => null);
      }

      onItemsChange(lockedServerItems);

      setBanner({
        type: 'success',
        text: `Berjaya menyimpan & menyegerakkan ${lockedServerItems.length} jawatan katalog (${totalPenyelarasAssigned} JR dilantik & ${totalAhliAssigned} AJK) ke mysg_catalog/${mysgPrimaryDocId} bagi ${displaySchoolName} (Sesi ${ay})!`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: `Gagal menyimpan katalog MySG: ${err?.message || 'Ralat tidak diketahui'}`,
      });
    } finally {
      setSaving(false);
    }
  };

  // Active JK group for the AJK selection modal
  const activeModalJkGroup = useMemo(
    () =>
      activeAhliIndukKey
        ? groupedJKCommittees.find((g) => g.indukKey === activeAhliIndukKey) || null
        : null,
    [activeAhliIndukKey, groupedJKCommittees]
  );

  // Eligible personnel for AJK modal (automatically filters out teachers who already hold a JR role in this committee!)
  const eligibleModalPersonnel = useMemo(() => {
    if (!activeModalJkGroup) return [];
    const jrIds = new Set(
      activeModalJkGroup.appointedJrTeachers.map((t) => t.teacherId).filter(Boolean)
    );
    const jrNames = new Set(
      activeModalJkGroup.appointedJrTeachers
        .map((t) => t.teacherName.toUpperCase())
        .filter(Boolean)
    );

    return personnel.filter((p) => {
      const pName = (p.name || '').toUpperCase();
      // Exclude teachers already serving as Setiausaha / Penyelaras / Ketua in this JK Induk
      if (jrIds.has(p.id) || jrNames.has(pName)) return false;

      if (!ahliSearchQuery.trim()) return true;
      const q = ahliSearchQuery.toLowerCase().trim();
      return (
        (p.name || '').toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q) ||
        (p.position || '').toLowerCase().includes(q)
      );
    });
  }, [personnel, activeModalJkGroup, ahliSearchQuery]);

  return (
    <div className="space-y-6">
      {/* Header Card with Interactive Session Switcher, Clone Button & Import Jawatankuasa Button */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-indigo-600 font-black text-xs uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4" />
                <span>MySG KPM &amp; SKPM Kualiti@Sekolah (V5 SSOT · Dwi-Tab JR &amp; JK)</span>
              </div>

              {/* Interactive Session Switcher Badge */}
              <div className="inline-flex items-center gap-1.5 bg-slate-900 text-white px-3 py-1 rounded-xl text-xs font-black">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                <span>Sesi:</span>
                <select
                  value={effectiveSession}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__NEW__') {
                      setShowAddYearInput(true);
                      return;
                    }
                    if (onSelectAcademicYear) onSelectAcademicYear(val);
                  }}
                  className="bg-slate-800 text-amber-300 border border-slate-700 rounded-lg px-2 py-0.5 text-xs font-black outline-none cursor-pointer"
                >
                  {sessionOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                  <option value="__NEW__">+ Sesi Baharu...</option>
                </select>
              </div>

              {isCurrentSession ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-black">
                  <span>🟢 Sesi Semasa ({effectiveSession})</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-black">
                  <span>
                    🟡 Mod Perancangan Sesi ({effectiveSession}) — Data Sesi 2026 Kekal Selamat
                  </span>
                </span>
              )}
            </div>

            {showAddYearInput && (
              <div className="mt-2 inline-flex items-center gap-2 bg-slate-100 p-2 rounded-xl border border-slate-300">
                <input
                  type="text"
                  value={customYearInput}
                  onChange={(e) => setCustomYearInput(e.target.value)}
                  placeholder="cth: 2029"
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold w-28"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const clean = customYearInput.trim();
                    if (!clean) return;
                    if (onAddNewAcademicYear) {
                      await onAddNewAcademicYear(clean);
                    } else if (onSelectAcademicYear) {
                      onSelectAcademicYear(clean);
                    }
                    setCustomYearInput('');
                    setShowAddYearInput(false);
                  }}
                  className="px-3 py-1 rounded-lg bg-indigo-600 text-white text-xs font-black cursor-pointer"
                >
                  Pilih Sesi
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddYearInput(false)}
                  className="text-slate-500 hover:text-slate-800 text-xs font-bold px-1"
                >
                  ✕
                </button>
              </div>
            )}

            <h3 className="text-xl font-black text-slate-900 mt-2">
              Pengurusan JR (Jawatan Rasmi) &amp; JK (Jawatankuasa Induk) MySG (Sesi {effectiveSession})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              <strong>Formula Beban MySG:</strong> Jumlah Mata ={' '}
              <span className="text-indigo-700 font-bold">
                JR · Jawatan Rasmi (Berat = 3m · Sederhana = 2m · Ringan = 1m)
              </span>{' '}
              +{' '}
              <span className="text-teal-700 font-bold">
                JK · Ahli Jawatankuasa (1m / JK Induk)
              </span>{' '}
              · Sasaran Ideal: <strong>10–12 Mata / Guru</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 1. SALIN LANTIKAN DARI SESI 2026 */}
            <button
              type="button"
              disabled={cloning}
              onClick={() => handleCloneFromPreviousSession('2026')}
              className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm cursor-pointer transition"
            >
              <Copy className="w-4 h-4" />
              <span>
                {cloning ? 'Menyalin...' : '📋 Salin Lantikan dari Sesi 2026'}
              </span>
            </button>

            {/* 2. PROMINENT IMPORT JAWATANKUASA BUTTON */}
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setShowImportModal(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md cursor-pointer transition"
            >
              <Upload className="w-4 h-4" />
              <span>📥 Import Jawatankuasa</span>
            </button>

            <button
              type="button"
              onClick={() => openSuratLantikanModal('TEACHER')}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md cursor-pointer transition border border-slate-700"
            >
              <ScrollText className="w-4 h-4 text-amber-400" />
              <span>📜 Jana Surat Lantikan</span>
            </button>

            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSaveAndSyncAll}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md cursor-pointer transition"
            >
              {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>
                {saving
                  ? 'Menyegerak...'
                  : `Simpan & Segerak 4-Arah (Sesi ${effectiveSession})`}
              </span>
            </button>
          </div>
        </div>

        {loading && (
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-bold flex items-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-indigo-600" />
            <span>
              Memuatkan katalog &amp; lantikan MySG Sesi {effectiveSession} secara masa nyata (onSnapshot)...
            </span>
          </div>
        )}

        {/* Bottom bar inside Header: Sessional Makluman Sync toggle & Summary */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-bold">
            <input
              type="checkbox"
              checked={syncToMakluman}
              onChange={(e) => setSyncToMakluman(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
            />
            <Bell className="w-3.5 h-3.5 text-indigo-600" />
            <span>
              Selaraskan Peringatan Kritikal ke Paparan Makluman (Ditanda khas untuk{' '}
              <strong>Sesi {effectiveSession}</strong> sahaja)
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2.5 font-bold text-slate-600">
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">
              📌 JR (Jawatan Rasmi Dilantik): {totalPenyelarasAssigned} / {items.length}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 border border-teal-200">
              🏛️ JK (Jawatankuasa Induk Unik): {groupedJKCommittees.length} JK · {totalAhliAssigned} AJK (1m/JK)
            </span>
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : banner.type === 'info'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-500 hover:text-slate-800 ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* CROSS-SESSION DIFF BANNER (Sesi 2026 vs Current Session, e.g. 2027)   */}
      {/* ===================================================================== */}
      {effectiveSession !== '2026' && !loadingSource2026 && sessionDiff && (
        sessionDiff.missingInTarget.length > 0 || sessionDiff.extraInTarget.length > 0 ? (
          <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50/90 text-amber-950 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-black text-amber-950">
                    Semakan Perbandingan Jawatan (Sesi 2026: {sessionDiff.sourceCount} JR vs Sesi{' '}
                    {effectiveSession}: {sessionDiff.targetCount} JR)
                  </div>
                  <div className="font-semibold text-amber-900">
                    {sessionDiff.missingInTarget.length > 0 && (
                      <span>
                        Terdapat <strong>{sessionDiff.missingInTarget.length}</strong> jawatan dalam
                        Sesi 2026 yang tiada dalam Sesi {effectiveSession}.
                      </span>
                    )}
                    {sessionDiff.missingInTarget.length > 0 &&
                      sessionDiff.extraInTarget.length > 0 &&
                      ' · '}
                    {sessionDiff.extraInTarget.length > 0 && (
                      <span>
                        Terdapat <strong>{sessionDiff.extraInTarget.length}</strong> jawatan
                        tambahan khusus dalam Sesi {effectiveSession}.
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {sessionDiff.missingInTarget.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreMissingFrom2026}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-sm transition-colors flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Pulihkan {sessionDiff.missingInTarget.length} Jawatan Hilang dari Sesi 2026</span>
                </button>
              )}
            </div>

            {sessionDiff.missingInTarget.length > 0 && (
              <div className="bg-white/85 rounded-xl border border-amber-200 p-3 space-y-1.5">
                <div className="text-[11px] font-black uppercase tracking-wider text-amber-900">
                  Senarai Jawatan Sesi 2026 yang Tiada dalam Sesi {effectiveSession}:
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {sessionDiff.missingInTarget.map((m, idx) => (
                    <div
                      key={`${m.id || m.kodMySG || idx}`}
                      className="text-[11px] px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-black text-amber-950">{m.jawatanRasmi}</span>
                        <span className="text-amber-800 ml-1.5">
                          ({m.pillar} · {m.kodMySG}
                          {m.kokoUnitName ? ` · Unit: ${m.kokoUnitName}` : ''})
                        </span>
                      </div>
                      {m.assignedTeacherName && (
                        <span className="text-[10px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded shrink-0">
                          {m.assignedTeacherName}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {sessionDiff.extraInTarget.length > 0 && (
              <div className="bg-white/85 rounded-xl border border-indigo-200 p-3 space-y-1.5">
                <div className="text-[11px] font-black uppercase tracking-wider text-indigo-900">
                  Jawatan Tambahan dalam Sesi {effectiveSession} (Tiada dalam Sesi 2026):
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {sessionDiff.extraInTarget.map((ex, idx) => (
                    <div
                      key={`${ex.id || ex.kodMySG || idx}`}
                      className="text-[11px] px-2.5 py-1.5 rounded-lg bg-indigo-50/70 border border-indigo-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-black text-indigo-950">{ex.jawatanRasmi}</span>
                        <span className="text-indigo-800 ml-1.5">
                          ({ex.pillar} · {ex.kodMySG})
                        </span>
                      </div>
                      {ex.assignedTeacherName && (
                        <span className="text-[10px] font-bold text-indigo-800 bg-white border border-indigo-200 px-1.5 py-0.5 rounded shrink-0">
                          {ex.assignedTeacherName}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="px-4 py-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/80 text-emerald-900 text-xs font-bold flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Senarai Jawatan Rasmi Sesi {effectiveSession} sepadan sepenuhnya dengan Sesi 2026 (
                {sessionDiff.targetCount} / {sessionDiff.sourceCount} JR).
              </span>
            </div>
          </div>
        )
      )}

      {/* ===================================================================== */}
      {/* TOP UNIFIED WORKLOAD RADAR (Radar Mata Beban Guru)                    */}
      {/* ===================================================================== */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-indigo-600" />
            <span>
              Radar Mata Beban Guru (Sesi {effectiveSession}) — Jumlah = Mata JR (3m/2m/1m) + Mata JK AJK (1m/JK)
            </span>
          </h4>
          <span className="text-[11px] font-bold text-slate-500">
            Hijau (10–12m: Ideal Seimbang) · Merah (&gt;12m: Lebih Beban) · Biru (&lt;10m: Boleh Ditambah)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {radarList.map((r, idx) => {
            const badgeColor =
              r.totalMata > 12
                ? 'bg-rose-100 text-rose-800 border-rose-300'
                : r.totalMata >= 10
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                : 'bg-indigo-50 text-indigo-800 border-indigo-200';
            return (
              <div
                key={`${r.teacherId}_${idx}`}
                className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 break-words leading-tight">
                    {r.teacherName}
                  </div>
                  <div className="text-[10px] text-indigo-700 font-bold mt-0.5">
                    📌 JR: {r.positionCount} Jawatan (B:{r.beratCount} S:{r.sederhanaCount} R:{r.ringanCount} = {r.jrMata}m)
                  </div>
                  <div className="text-[10px] text-teal-700 font-bold">
                    🏛️ JK: + {r.ahliCount || 0} AJK ({r.ahliCount || 0}m)
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-xl border text-xs font-black ${badgeColor}`}
                  >
                    {r.totalMata}m
                  </span>
                  {(r.positionCount > 0 || (r.ahliCount || 0) > 0) && (
                    <button
                      type="button"
                      onClick={() => openSuratLantikanModal('TEACHER', r.teacherId || r.teacherName)}
                      className="px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-indigo-700 text-amber-300 hover:text-white text-[10px] font-black cursor-pointer transition flex items-center gap-1"
                      title={`Jana Surat Lantikan untuk ${r.teacherName}`}
                    >
                      <span>📜 Surat</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* DEDICATED DUAL SUB-TAB SWITCHER: JR vs JK                             */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setActiveSubMode('JR')}
          className={`p-4 rounded-3xl border text-left transition flex items-center justify-between gap-3 cursor-pointer ${
            activeSubMode === 'JR'
              ? 'bg-indigo-600 border-indigo-600 text-white shadow-lg shadow-indigo-600/20'
              : 'bg-white border-slate-200 text-slate-800 hover:border-indigo-300'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                activeSubMode === 'JR' ? 'bg-white/20 text-white' : 'bg-indigo-50 text-indigo-600'
              }`}
            >
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-black uppercase tracking-wide">
                📌 JR · Jawatan Rasmi &amp; Penyelaras
              </div>
              <div
                className={`text-xs font-medium mt-0.5 ${
                  activeSubMode === 'JR' ? 'text-indigo-100' : 'text-slate-500'
                }`}
              >
                Lantikan individu (Setiausaha, Penyelaras, Ketua Panitia · Berat 3m / Sederhana 2m / Ringan 1m)
              </div>
            </div>
          </div>
          <span
            className={`px-3 py-1 rounded-xl text-xs font-black shrink-0 ${
              activeSubMode === 'JR'
                ? 'bg-white text-indigo-700'
                : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
            }`}
          >
            {totalPenyelarasAssigned} / {items.length} JR
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubMode('JK')}
          className={`p-4 rounded-3xl border text-left transition flex items-center justify-between gap-3 cursor-pointer ${
            activeSubMode === 'JK'
              ? 'bg-teal-600 border-teal-600 text-white shadow-lg shadow-teal-600/20'
              : 'bg-white border-slate-200 text-slate-800 hover:border-teal-300'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                activeSubMode === 'JK' ? 'bg-white/20 text-white' : 'bg-teal-50 text-teal-600'
              }`}
            >
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-black uppercase tracking-wide">
                🏛️ JK · Jawatankuasa Induk &amp; AJK
              </div>
              <div
                className={`text-xs font-medium mt-0.5 ${
                  activeSubMode === 'JK' ? 'text-teal-100' : 'text-slate-500'
                }`}
              >
                Struktur Jawatankuasa Induk (Auto-segerak SU/Penyelaras JR + Lantikan AJK · 1m / JK)
              </div>
            </div>
          </div>
          <span
            className={`px-3 py-1 rounded-xl text-xs font-black shrink-0 ${
              activeSubMode === 'JK'
                ? 'bg-white text-teal-700'
                : 'bg-teal-50 text-teal-700 border border-teal-200'
            }`}
          >
            {groupedJKCommittees.length} JK · {totalAhliAssigned} AJK
          </span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* SUB-TAB 1: 📌 JR · JAWATAN RASMI & PENYELARAS                         */}
      {/* ===================================================================== */}
      {activeSubMode === 'JR' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          {/* Top Filters Bar: Pillar Filter + Tahap Beban Filter + Search + Add New JR Button */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {PILLAR_TABS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPillarFilter(p.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black cursor-pointer transition ${
                    pillarFilter === p.id
                      ? 'bg-indigo-600 text-white shadow'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}

              <div className="h-5 w-px bg-slate-200 mx-1 hidden sm:block" />

              {/* Workload Level Filter (Berat 3m / Sederhana 2m / Ringan 1m) */}
              {(
                [
                  { id: 'ALL', label: 'Semua Beban' },
                  { id: 'BERAT', label: 'Berat (3m)' },
                  { id: 'SEDERHANA', label: 'Sederhana (2m)' },
                  { id: 'RINGAN', label: 'Ringan (1m)' },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBebanFilter(b.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition ${
                    bebanFilter === b.id
                      ? 'bg-slate-900 text-amber-300 shadow'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari Jawatan Rasmi / Kod / Guru..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="button"
                disabled={pullingKoko || loading}
                onClick={handlePullFromKokurikulum}
                className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer shadow-sm transition"
                title="Tarik semua unit, Ketua Penasihat & Penasihat Bersama terus dari modul Kokurikulum"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pullingKoko ? 'animate-spin' : ''}`} />
                <span>
                  {pullingKoko ? 'Menarik...' : 'Tarik dari Kokurikulum'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowAddJrForm((prev) => !prev)}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>+ Tambah Jawatan Rasmi (JR)</span>
              </button>
            </div>
          </div>

          {pillarFilter === 'KOKURIKULUM' && (
            <div className="px-4 py-3 rounded-2xl bg-teal-50/80 border border-teal-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-teal-950 font-semibold">
                🏅 Setiap unit <strong>Badan Beruniform, Kelab &amp; Persatuan, dan Sukan &amp; Permainan</strong> menyokong pelantikan <strong>Ketua Penasihat</strong> dan <strong>Penasihat Bersama 1 &amp; 2</strong> — klik butang di sebelah untuk menarik terus senarai terkini dari modul Kokurikulum (Sesi {effectiveSession}).
              </span>
              <button
                type="button"
                disabled={pullingKoko || loading}
                onClick={handlePullFromKokurikulum}
                className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-[11px] font-black uppercase flex items-center gap-1.5 cursor-pointer shrink-0 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pullingKoko ? 'animate-spin' : ''}`} />
                <span>{pullingKoko ? 'Menarik Data...' : 'Tarik Penasihat Bersama dari Kokurikulum'}</span>
              </button>
            </div>
          )}

          {/* Collapsible Add New JR Form */}
          {showAddJrForm && (
            <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-indigo-900">
                  + Tambah Jawatan Rasmi &amp; Penyelaras Baharu (JR)
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddJrForm(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  Tutup ✕
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-600 block mb-1">
                    Kod MySG
                  </label>
                  <input
                    type="text"
                    value={newKod}
                    onChange={(e) => setNewKod(e.target.value)}
                    placeholder="cth: JR-KURI-17"
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-600 block mb-1">
                    Bidang
                  </label>
                  <select
                    value={newPillar}
                    onChange={(e) => setNewPillar(e.target.value as MySGPillar)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold"
                  >
                    <option value="PENTADBIRAN">1. PENTADBIRAN</option>
                    <option value="KURIKULUM">2. KURIKULUM</option>
                    <option value="HEM">3. HEM</option>
                    <option value="KOKURIKULUM">4. KOKURIKULUM</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-black uppercase text-slate-600 block mb-1">
                    Jawatankuasa Induk (JK)
                  </label>
                  <input
                    type="text"
                    list="mysg-induk-suggestions"
                    value={newInduk}
                    onChange={(e) => setNewInduk(e.target.value)}
                    placeholder="cth: JK Panitia Mata Pelajaran"
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold"
                  />
                  <datalist id="mysg-induk-suggestions">
                    {distinctIndukNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-600 block mb-1">
                    Jawatan Rasmi (JR)
                  </label>
                  <input
                    type="text"
                    value={newJawatan}
                    onChange={(e) => setNewJawatan(e.target.value)}
                    placeholder="cth: Ketua Panitia RBT"
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-600 block mb-1">
                    Tahap Beban
                  </label>
                  <select
                    value={newBeban}
                    onChange={(e) => setNewBeban(e.target.value as MySGTahapBeban)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold"
                  >
                    <option value="BERAT">BERAT (3m)</option>
                    <option value="SEDERHANA">SEDERHANA (2m)</option>
                    <option value="RINGAN">RINGAN (1m)</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 items-end">
                <div className="flex-1 w-full">
                  <label className="text-[10px] font-black uppercase text-slate-600 block mb-1">
                    Deskripsi Tugas &amp; Rujukan SKPM (Pilihan)
                  </label>
                  <input
                    type="text"
                    value={newDeskripsi}
                    onChange={(e) => setNewDeskripsi(e.target.value)}
                    placeholder="cth: SKPM Standard 3.1.2.1 — Memimpin Panitia RBT dan penyelarasan PBD"
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-2 text-xs font-bold"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomJrItem}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Simpan Jawatan Rasmi</span>
                </button>
              </div>
            </div>
          )}

          {/* Clean JR Table (NO AJK clutter here) */}
          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-600 font-black uppercase text-[10px] border-b border-slate-200">
                  <th className="py-3 px-4 w-36">Kod MySG &amp; SKPM</th>
                  <th className="py-3 px-3 w-32">Bidang</th>
                  <th className="py-3 px-4">Jawatan Rasmi (JR) &amp; Jawatankuasa Induk (JK)</th>
                  <th className="py-3 px-3 w-40">Tahap Beban (JR)</th>
                  <th className="py-3 px-4 min-w-[260px]">
                    Guru Dilantik (Setiausaha / Penyelaras / Ketua)
                  </th>
                  <th className="py-3 px-3 w-24 text-center">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                {filteredJrItems.map((item, idx) => {
                  const actualIdx = items.indexOf(item);
                  const itemId = getMySGItemId(item, actualIdx >= 0 ? actualIdx : idx);
                  const isEditing = editingJrId === itemId && editDraft !== null;
                  const bebanBadge =
                    item.tahapBeban === 'BERAT'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : item.tahapBeban === 'SEDERHANA'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-sky-50 text-sky-800 border-sky-200';

                  if (isEditing && editDraft) {
                    return (
                      <tr key={itemId} className="bg-indigo-50/50 align-middle">
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            value={editDraft.kodMySG}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, kodMySG: e.target.value })
                            }
                            className="w-full bg-white border border-indigo-300 rounded-lg px-2 py-1 text-xs font-mono font-bold"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={editDraft.pillar}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                pillar: e.target.value as MySGPillar,
                              })
                            }
                            className="w-full bg-white border border-indigo-300 rounded-lg px-2 py-1 text-[11px] font-bold"
                          >
                            <option value="PENTADBIRAN">PENTADBIRAN</option>
                            <option value="KURIKULUM">KURIKULUM</option>
                            <option value="HEM">HEM</option>
                            <option value="KOKURIKULUM">KOKURIKULUM</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 space-y-1.5">
                          <input
                            type="text"
                            value={editDraft.jawatanRasmi}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, jawatanRasmi: e.target.value })
                            }
                            placeholder="Jawatan Rasmi (JR)"
                            className="w-full bg-white border border-indigo-300 rounded-lg px-2.5 py-1 text-xs font-black"
                          />
                          <input
                            type="text"
                            list="mysg-induk-suggestions"
                            value={editDraft.jawatankuasaInduk}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                jawatanRasmi: editDraft.jawatanRasmi,
                                jawatankuasaInduk: e.target.value,
                              })
                            }
                            placeholder="Jawatankuasa Induk (JK)"
                            className="w-full bg-white border border-indigo-300 rounded-lg px-2.5 py-1 text-[11px] font-bold text-slate-700"
                          />
                          <input
                            type="text"
                            value={editDraft.deskripsiTugas}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, deskripsiTugas: e.target.value })
                            }
                            placeholder="Deskripsi tugas / Rujukan SKPM"
                            className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-[10px] text-slate-600"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={editDraft.tahapBeban}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                tahapBeban: e.target.value as MySGTahapBeban,
                              })
                            }
                            className="w-full bg-white border border-indigo-300 rounded-lg px-2 py-1 text-[11px] font-bold"
                          >
                            <option value="BERAT">BERAT (3m)</option>
                            <option value="SEDERHANA">SEDERHANA (2m)</option>
                            <option value="RINGAN">RINGAN (1m)</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-500">
                          <div>Ketua: {item.assignedTeacherName || 'Belum Dilantik'}</div>
                          {Array.isArray(item.kokoPenasihatBersama) &&
                            item.kokoPenasihatBersama.length > 0 && (
                              <div className="text-[10px] text-teal-700 mt-0.5">
                                Penasihat Bersama:{' '}
                                {item.kokoPenasihatBersama.map((co) => co.teacherName).join(', ')}
                              </div>
                            )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleSaveEditJr(itemId)}
                              className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                              title="Simpan Perubahan"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingJrId(null);
                                setEditDraft(null);
                              }}
                              className="p-1.5 rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer"
                              title="Batal"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  const isKokoUnitRow = isKokoUnitPenyelarasItem(item);
                  const kokoCoList = Array.isArray(item.kokoPenasihatBersama)
                    ? item.kokoPenasihatBersama
                    : [];
                  const resolvePersonnelIdForCo = (co?: MySGAhliItem) => {
                    if (!co) return '';
                    const found = personnel.find(
                      (p) =>
                        (co.teacherId && p.id === co.teacherId) ||
                        (co.teacherName &&
                          p.name.toUpperCase() === co.teacherName.trim().toUpperCase())
                    );
                    return found?.id || co.teacherId || '';
                  };
                  const coSlot0Id = resolvePersonnelIdForCo(kokoCoList[0]);
                  const coSlot1Id = resolvePersonnelIdForCo(kokoCoList[1]);
                  const ketuaNameUpper = (item.assignedTeacherName || '').trim().toUpperCase();
                  const hasAnyKokoOrJrTeacher = Boolean(
                    item.assignedTeacherId ||
                      item.assignedTeacherName ||
                      kokoCoList.length > 0
                  );

                  return (
                    <tr key={itemId} className="hover:bg-slate-50 align-middle">
                      <td className="py-3 px-4 font-mono text-[11px]">
                        <div className="font-bold text-indigo-700">{item.kodMySG}</div>
                        <div className="text-[10px] text-slate-400">{item.skpmBucket}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-black">
                          {item.pillar}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {(() => {
                          const unitLabel = extractKokoUnitNameFromItem(item);
                          return (
                            <>
                              <div className="font-black text-slate-900 text-xs">
                                {item.jawatanRasmi}
                                {unitLabel && (
                                  <span className="ml-1.5 text-emerald-700 font-extrabold">
                                    — Unit: {unitLabel}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-indigo-600 font-bold mt-0.5 flex items-center gap-1">
                                <Building2 className="w-3 h-3 shrink-0" />
                                <span>{item.jawatankuasaInduk}</span>
                              </div>
                              {(item.deskripsiTugas || item.skpmStandardRef) && (
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  {item.deskripsiTugas || item.skpmStandardRef}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={item.tahapBeban}
                          onChange={(e) =>
                            handleChangeBeban(itemId, e.target.value as MySGTahapBeban)
                          }
                          className={`border rounded-lg px-2.5 py-1 text-[11px] font-black cursor-pointer ${bebanBadge}`}
                        >
                          <option value="BERAT">BERAT (3m)</option>
                          <option value="SEDERHANA">SEDERHANA (2m)</option>
                          <option value="RINGAN">RINGAN (1m)</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        {isKokoUnitRow ? (
                          <div className="space-y-1.5">
                            <div>
                              <span className="text-[10px] font-black uppercase tracking-wide text-indigo-700 block mb-0.5">
                                Ketua Penasihat ({item.mataBeban}m)
                              </span>
                              <select
                                value={item.assignedTeacherId || ''}
                                onChange={(e) => handleAssignJrTeacher(itemId, e.target.value)}
                                className={`w-full border rounded-xl px-3 py-1.5 text-xs font-bold outline-none transition ${
                                  item.assignedTeacherId
                                    ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950'
                                    : 'bg-slate-50 border-slate-200 text-slate-600 focus:border-indigo-500'
                                }`}
                              >
                                <option value="">
                                  -- Pilih Ketua Penasihat (JR · {item.mataBeban}m) --
                                </option>
                                {personnel.map((p, pIdx) => (
                                  <option key={`${p.id}_${pIdx}`} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wide text-teal-700 block mb-0.5">
                                  Penasihat Bersama 1
                                </span>
                                <select
                                  value={coSlot0Id}
                                  onChange={(e) =>
                                    handleAssignKokoCoAdvisor(itemId, 0, e.target.value)
                                  }
                                  className={`w-full border rounded-xl px-2.5 py-1.5 text-[11px] font-bold outline-none transition ${
                                    coSlot0Id
                                      ? 'bg-teal-50/80 border-teal-300 text-teal-950'
                                      : 'bg-slate-50 border-slate-200 text-slate-600 focus:border-teal-500'
                                  }`}
                                >
                                  <option value="">-- Penasihat Bersama 1 --</option>
                                  {coSlot0Id && !personnel.some((p) => p.id === coSlot0Id) && (
                                    <option value={coSlot0Id}>
                                      {kokoCoList[0]?.teacherName || coSlot0Id}
                                    </option>
                                  )}
                                  {personnel
                                    .filter(
                                      (p) =>
                                        p.id !== item.assignedTeacherId &&
                                        p.name.toUpperCase() !== ketuaNameUpper &&
                                        p.id !== coSlot1Id
                                    )
                                    .map((p, pIdx) => (
                                      <option key={`co0_${p.id}_${pIdx}`} value={p.id}>
                                        {p.name}
                                      </option>
                                    ))}
                                </select>
                              </div>

                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wide text-teal-700 block mb-0.5">
                                  Penasihat Bersama 2
                                </span>
                                <select
                                  value={coSlot1Id}
                                  onChange={(e) =>
                                    handleAssignKokoCoAdvisor(itemId, 1, e.target.value)
                                  }
                                  className={`w-full border rounded-xl px-2.5 py-1.5 text-[11px] font-bold outline-none transition ${
                                    coSlot1Id
                                      ? 'bg-teal-50/80 border-teal-300 text-teal-950'
                                      : 'bg-slate-50 border-slate-200 text-slate-600 focus:border-teal-500'
                                  }`}
                                >
                                  <option value="">-- Penasihat Bersama 2 --</option>
                                  {coSlot1Id && !personnel.some((p) => p.id === coSlot1Id) && (
                                    <option value={coSlot1Id}>
                                      {kokoCoList[1]?.teacherName || coSlot1Id}
                                    </option>
                                  )}
                                  {personnel
                                    .filter(
                                      (p) =>
                                        p.id !== item.assignedTeacherId &&
                                        p.name.toUpperCase() !== ketuaNameUpper &&
                                        p.id !== coSlot0Id
                                    )
                                    .map((p, pIdx) => (
                                      <option key={`co1_${p.id}_${pIdx}`} value={p.id}>
                                        {p.name}
                                      </option>
                                    ))}
                                </select>
                              </div>
                            </div>

                            {kokoCoList.length > 2 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {kokoCoList.slice(2).map((extraCo, extraIdx) => (
                                  <span
                                    key={`extra_co_${extraCo.teacherId || extraCo.teacherName}_${extraIdx}`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-[10px] font-bold text-teal-900"
                                  >
                                    <span>
                                      +{extraIdx + 3}. {extraCo.teacherName}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleAssignKokoCoAdvisor(itemId, 2 + extraIdx, '')
                                      }
                                      className="text-teal-700 hover:text-rose-600 cursor-pointer"
                                      title="Buang Penasihat Bersama ini"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <select
                            value={item.assignedTeacherId || ''}
                            onChange={(e) => handleAssignJrTeacher(itemId, e.target.value)}
                            className={`w-full border rounded-xl px-3 py-2 text-xs font-bold outline-none transition ${
                              item.assignedTeacherId
                                ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950'
                                : 'bg-slate-50 border-slate-200 text-slate-600 focus:border-indigo-500'
                            }`}
                          >
                            <option value="">
                              -- Pilih Guru Dilantik (JR · {item.mataBeban}m) --
                            </option>
                            {personnel.map((p, pIdx) => (
                              <option key={`${p.id}_${pIdx}`} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {hasAnyKokoOrJrTeacher && (
                            <button
                              type="button"
                              onClick={() => {
                                if (item.assignedTeacherId || item.assignedTeacherName) {
                                  openSuratLantikanModal(
                                    'TEACHER',
                                    item.assignedTeacherId || item.assignedTeacherName || ''
                                  );
                                } else if (kokoCoList[0]) {
                                  openSuratLantikanModal(
                                    'TEACHER',
                                    kokoCoList[0].teacherId || kokoCoList[0].teacherName
                                  );
                                }
                              }}
                              className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-black cursor-pointer transition"
                              title={`Jana Surat Lantikan untuk ${
                                item.assignedTeacherName || kokoCoList[0]?.teacherName || 'Guru'
                              }`}
                            >
                              📜 Surat
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleStartEditJr(item, idx)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 cursor-pointer transition"
                            title="Sunting Jawatan Rasmi"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteJrItem(itemId)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 cursor-pointer transition"
                            title="Padam Jawatan Rasmi"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredJrItems.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400 text-xs font-bold">
                      Tiada Jawatan Rasmi (JR) sepadan dengan tapisan semasa.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: 🏛️ JK · JAWATANKUASA INDUK & AJK (DEDUPLICATED CARDS)      */}
      {/* ===================================================================== */}
      {activeSubMode === 'JK' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-5">
          {/* Pillar & Search Filter for JK Induk Cards */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {PILLAR_TABS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPillarFilter(p.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black cursor-pointer transition ${
                    pillarFilter === p.id
                      ? 'bg-teal-600 text-white shadow'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari Jawatankuasa Induk / Penyelaras / AJK..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-teal-50/70 border border-teal-200 text-xs text-teal-900 font-semibold flex flex-wrap items-center justify-between gap-2">
            <span>
              🏛️ Setiap kad mewakili <strong>1 Jawatankuasa Induk Unik</strong> (Telah dinyah-pendua secara automatik). Barisan Setiausaha &amp; Penyelaras disegerakkan secara baca-sahaja daripada tab <strong>JR</strong>, dan guru tersebut ditapis keluar secara automatik daripada senarai pilihan <strong>AJK (1m)</strong> untuk mengelakkan pertindihan mata.
            </span>
            <span className="font-black text-teal-800 shrink-0">
              Dipaparkan: {filteredJkCommittees.length} Jawatankuasa Induk
            </span>
          </div>

          {/* Grid of Deduplicated JK Induk Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredJkCommittees.map((group) => {
              return (
                <div
                  key={group.indukKey}
                  className="rounded-3xl border border-slate-200 bg-slate-50/50 p-5 flex flex-col justify-between gap-4 hover:border-teal-300 transition shadow-xs"
                >
                  <div className="space-y-3">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-black uppercase">
                            {group.pillar}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-700 text-[10px] font-bold">
                            {group.skpmBucket}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black">
                            {group.jrPositions.length} Jawatan Rasmi (JR)
                          </span>
                        </div>
                        <h4 className="text-sm sm:text-base font-black text-slate-900 mt-1.5">
                          {group.jawatankuasaInduk}
                        </h4>
                      </div>

                      <button
                        type="button"
                        onClick={() => openSuratLantikanModal('COMMITTEE', group.indukKey)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-teal-700 text-amber-300 hover:text-white text-[10px] font-black uppercase flex items-center gap-1 shrink-0 cursor-pointer shadow-xs transition"
                        title={`Jana Surat Lantikan Jawatankuasa: ${group.jawatankuasaInduk}`}
                      >
                        <span>📜 Surat</span>
                      </button>
                    </div>

                    {/* Section 1: Read-only Synced Setiausaha / Penyelaras from JR tab */}
                    <div className="p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700 flex items-center gap-1">
                          <Briefcase className="w-3 h-3" />
                          <span>
                            Setiausaha / Penyelaras / Ketua (Auto-Segerak dari Tab JR)
                          </span>
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {group.jrPositions.map((jr, jrIdx) => {
                          const hasTeacher = Boolean(
                            jr.assignedTeacherId || jr.assignedTeacherName
                          );
                          return (
                            <div
                              key={getMySGItemId(jr, jrIdx)}
                              className={`px-2.5 py-1.5 rounded-xl border text-[11px] flex flex-col ${
                                hasTeacher
                                  ? 'bg-indigo-50/70 border-indigo-200 text-indigo-950'
                                  : 'bg-slate-50 border-slate-200 text-slate-400'
                              }`}
                            >
                              <span className="text-[10px] font-bold text-slate-500">
                                {jr.jawatanRasmi}
                                {extractKokoUnitNameFromItem(jr)
                                  ? ` — Unit: ${extractKokoUnitNameFromItem(jr)}`
                                  : ''}{' '}
                                ({jr.mataBeban}m)
                              </span>
                              <span className="font-black">
                                {hasTeacher
                                  ? jr.assignedTeacherName
                                  : 'Belum Dilantik (Lantik di Tab JR)'}
                              </span>
                              {Array.isArray(jr.kokoPenasihatBersama) &&
                                jr.kokoPenasihatBersama.length > 0 && (
                                  <span className="text-[10px] font-semibold text-teal-800 mt-0.5">
                                    Penasihat Bersama:{' '}
                                    {jr.kokoPenasihatBersama
                                      .map((co) => co.teacherName)
                                      .join(', ')}
                                  </span>
                                )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Clean Ahli Jawatankuasa (AJK · 1m) Multi-Select */}
                  <div className="p-3.5 rounded-2xl bg-white border border-teal-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-teal-800 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-teal-600" />
                        <span>
                          Ahli Jawatankuasa (AJK · 1m) — {group.ahliList.length} Guru
                        </span>
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setAhliSearchQuery('');
                          setActiveAhliIndukKey(group.indukKey);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer shadow-xs transition"
                      >
                        <Plus className="w-3 h-3" />
                        <span>+ Tambah Ahli Jawatankuasa (AJK · 1m)</span>
                      </button>
                    </div>

                    {group.ahliList.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {group.ahliList.map((ahli, aIdx) => (
                          <span
                            key={`${group.indukKey}_ahli_${ahli.teacherId || aIdx}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-teal-50 border border-teal-200 text-teal-950 text-[11px] font-bold"
                          >
                            <span>{ahli.teacherName}</span>
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveJkAhliMember(
                                  group,
                                  ahli.teacherId || ahli.teacherName
                                )
                              }
                              className="text-teal-600 hover:text-rose-600 font-black cursor-pointer"
                              title="Keluarkan daripada AJK"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 italic">
                        Tiada AJK biasa dipilih. Klik &ldquo;+ Tambah Ahli Jawatankuasa (AJK · 1m)&rdquo; untuk memilih guru.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: MULTI-SELECT AHLI JAWATANKUASA (AJK · 1m) FOR A JK INDUK     */}
      {/* ===================================================================== */}
      {activeModalJkGroup && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-teal-400">
                  Pilih Ahli Jawatankuasa (AJK · 1 Mata Beban) — Sesi {effectiveSession}
                </div>
                <h4 className="text-base font-black mt-0.5">
                  {activeModalJkGroup.jawatankuasaInduk}
                </h4>
                <p className="text-[11px] text-slate-300 mt-1">
                  Guru yang telah memegang Jawatan Rasmi (Setiausaha / Penyelaras / Ketua) dalam jawatankuasa ini telah <strong>ditapis keluar secara automatik</strong> bagi mengelakkan kiraan mata berganda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveAhliIndukKey(null)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Show read-only excluded JR holders of this committee */}
              {activeModalJkGroup.appointedJrTeachers.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-[11px]">
                  <div className="font-black text-indigo-900 uppercase text-[10px] mb-1">
                    📌 Dikecualikan Automatik (Sudah Dilantik sebagai Setiausaha / Penyelaras JR):
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeModalJkGroup.appointedJrTeachers.map((jr, idx) => (
                      <span
                        key={jr.id || `${jr.kodMySG}_${idx}`}
                        className="px-2 py-0.5 rounded-lg bg-white border border-indigo-200 text-indigo-900 font-bold text-[10px]"
                      >
                        {jr.teacherName} ({jr.jawatanRasmi} · {jr.mataBeban}m)
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={ahliSearchQuery}
                    onChange={(e) => setAhliSearchQuery(e.target.value)}
                    placeholder="Cari nama guru untuk AJK..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectAllJkAhliInModal(activeModalJkGroup, true)}
                  className="px-2.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-[10px] font-black uppercase cursor-pointer"
                >
                  Pilih Semua
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectAllJkAhliInModal(activeModalJkGroup, false)}
                  className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-black uppercase cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-2xl">
                {eligibleModalPersonnel.map((p, idx) => {
                  const isSelected = activeModalJkGroup.ahliList.some(
                    (a) =>
                      a.teacherId === p.id ||
                      a.teacherName.toUpperCase() === (p.name || '').toUpperCase()
                  );
                  return (
                    <div
                      key={`${p.id}_${idx}`}
                      onClick={() => handleToggleJkAhliMember(activeModalJkGroup, p)}
                      className={`p-3 flex items-center justify-between gap-3 text-xs transition cursor-pointer ${
                        isSelected
                          ? 'bg-teal-50/70 text-teal-950 font-bold'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-teal-600 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-bold uppercase break-words">{p.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {p.position || 'GURU'} {p.grade ? `· ${p.grade}` : ''}
                          </div>
                        </div>
                      </div>

                      {isSelected && (
                        <span className="px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 border border-teal-300 text-[10px] font-black shrink-0">
                          AHLI (AJK · 1m)
                        </span>
                      )}
                    </div>
                  );
                })}
                {eligibleModalPersonnel.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-400 font-bold">
                    Tiada guru lain yang layak untuk dipilih.
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs font-bold text-slate-600">
                  Terpilih:{' '}
                  <strong className="text-teal-700">
                    {activeModalJkGroup.ahliList.length} Guru AJK ({activeModalJkGroup.ahliList.length} Mata Beban)
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveAhliIndukKey(null)}
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black uppercase cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: 📥 IMPORT JAWATANKUASA (.XLSX / .CSV / GOOGLE SHEETS)        */}
      {/* ===================================================================== */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-4xl w-full overflow-hidden my-8">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>
                    Pusat Import Jawatankuasa &amp; Takwim Peringatan MySG (Sesi {effectiveSession})
                  </span>
                </div>
                <h4 className="text-lg font-black mt-0.5">
                  📥 Import Jawatankuasa (.xlsx / .csv / Google Sheets)
                </h4>
                <p className="text-xs text-slate-300 mt-0.5">
                  Serasi sepenuhnya dengan format berbilang helaian{' '}
                  <code className="text-amber-300 font-mono">
                    iSEPADU_MySG_Jawatankuasa_Tugas_Dan_Peringatan-v3.xlsx
                  </code>{' '}
                  (Imbas automatik <strong>1. Pentadbiran</strong>, <strong>2. Kurikulum</strong>,{' '}
                  <strong>3. Hal Ehwal Murid</strong>, <strong>4. Kokurikulum</strong> &amp;{' '}
                  <strong>Takwim Peringatan Sistem</strong> · Abai <em>Ringkasan</em> &amp; baris{' '}
                  <em>JUMLAH</em>).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowImportModal(false);
                  setImportParseResult(null);
                  setImportError(null);
                }}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Step 1: Upload File, Google Sheets URL, or Download Template */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* Local Excel / CSV File Upload */}
                <div className="lg:col-span-5 p-4 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-black text-emerald-950 uppercase flex items-center gap-1.5">
                      <Upload className="w-4 h-4 text-emerald-600" />
                      <span>1. Muat Naik Fail Excel (.xlsx) / CSV</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">
                      Pilih fail jadual jawatankuasa sekolah anda. Sistem akan memisahkan{' '}
                      <strong>Jawatan Rasmi (JR)</strong> dan menyah-pendua{' '}
                      <strong>Jawatankuasa Induk (JK)</strong> secara automatik.
                    </p>
                  </div>
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleFileUploadImport}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={importingFile}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>
                        {importingFile ? 'Sedang Membaca Fail...' : 'Pilih Fail .xlsx / .csv'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Google Sheets URL Sync */}
                <div className="lg:col-span-4 p-4 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-black text-slate-900 uppercase flex items-center gap-1.5">
                      <Link2 className="w-4 h-4 text-indigo-600" />
                      <span>2. Pautan Google Sheets</span>
                    </div>
                    <input
                      type="text"
                      value={importSheetUrl}
                      onChange={(e) => setImportSheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full mt-2 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={importingFile || !importSheetUrl.trim()}
                    onClick={handleGoogleSheetsImport}
                    className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${importingFile ? 'animate-spin' : ''}`} />
                    <span>Tarik &amp; Analisis Google Sheets</span>
                  </button>
                </div>

                {/* Download Standard Multi-sheet Template */}
                <div className="lg:col-span-3 p-4 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-black text-slate-900 uppercase flex items-center gap-1.5">
                      <Download className="w-4 h-4 text-amber-600" />
                      <span>3. Templat Standard v3</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">
                      Muat turun templat rasmi 6-helaian (Ringkasan, 1–4 Bidang &amp; Takwim Peringatan).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadMySGImportTemplateExcel(
                        items,
                        displaySchoolName,
                        effectiveSession
                      )
                    }
                    className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Muat Turun Templat</span>
                  </button>
                </div>
              </div>

              {importError && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {/* Step 2: Pre-Import Preview & Deduplication Verification */}
              {importParseResult && (
                <div className="space-y-4 pt-3 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                        Pratonton &amp; Pengesahan Nyah-Pendua Sebelum Import
                      </span>
                      <h5 className="text-sm font-black text-slate-900">
                        Fail Dianalisis: {importSourceFileName} (Helaian Diimbas:{' '}
                        {importParseResult.scannedSheets.join(', ')})
                      </h5>
                    </div>
                    {importParseResult.ignoredSheets.length > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-bold">
                        Diabaikan Automatik: {importParseResult.ignoredSheets.join(', ')} &amp;{' '}
                        {importParseResult.ignoredSummaryRows} baris JUMLAH
                      </span>
                    )}
                  </div>

                  {/* 4 Summary Metrics Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200">
                      <div className="text-[10px] font-black uppercase text-indigo-700">
                        📌 Jumlah Jawatan Rasmi (JR)
                      </div>
                      <div className="text-2xl font-black text-indigo-950 mt-0.5">
                        {importParseResult.jrItems.length}
                      </div>
                      <div className="text-[10px] text-indigo-800 font-bold mt-0.5">
                        Dipadankan Guru: {importParseResult.matchedTeacherCount} jawatan
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200">
                      <div className="text-[10px] font-black uppercase text-teal-700">
                        🏛️ Jawatankuasa Induk Unik (JK)
                      </div>
                      <div className="text-2xl font-black text-teal-950 mt-0.5">
                        {importParseResult.groupedJK.length}
                      </div>
                      <div className="text-[10px] text-teal-800 font-bold mt-0.5">
                        Telah dinyah-pendua automatik
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
                      <div className="text-[10px] font-black uppercase text-amber-800">
                        ⚡ Semakan Jawatan Pendua
                      </div>
                      <div className="text-2xl font-black text-amber-950 mt-0.5">
                        {importParseResult.duplicateWarnings.length}
                      </div>
                      <div className="text-[10px] text-amber-800 font-bold mt-0.5">
                        {importParseResult.duplicateWarnings.length === 0
                          ? 'Tiada pendua (100% Bersih)'
                          : 'Pendua digabungkan automatik'}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200">
                      <div className="text-[10px] font-black uppercase text-purple-800">
                        🔔 Takwim Peringatan Sistem
                      </div>
                      <div className="text-2xl font-black text-purple-950 mt-0.5">
                        {importParseResult.takwimReminders.length}
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-purple-900 mt-0.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={syncImportedTakwim}
                          onChange={(e) => setSyncImportedTakwim(e.target.checked)}
                          className="rounded text-purple-600"
                        />
                        <span>Segerak ke Makluman</span>
                      </label>
                    </div>
                  </div>

                  {/* Duplicate Warnings Alert if any */}
                  {importParseResult.duplicateWarnings.length > 0 && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
                      <div className="font-black flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <span>
                          Peringatan Nyah-Pendua Automatik ({importParseResult.duplicateWarnings.length} item):
                        </span>
                      </div>
                      <ul className="list-disc list-inside text-[11px] font-semibold space-y-0.5 max-h-24 overflow-y-auto">
                        {importParseResult.duplicateWarnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Preview Switcher Tabs */}
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                    <button
                      type="button"
                      onClick={() => setImportPreviewTab('JR')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                        importPreviewTab === 'JR'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      📌 Pratonton JR ({importParseResult.jrItems.length} Jawatan Rasmi)
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportPreviewTab('JK')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                        importPreviewTab === 'JK'
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      🏛️ Pratonton JK Induk ({importParseResult.groupedJK.length} Jawatankuasa)
                    </button>
                    {importParseResult.takwimReminders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setImportPreviewTab('TAKWIM')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                          importPreviewTab === 'TAKWIM'
                            ? 'bg-purple-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        🔔 Takwim Peringatan ({importParseResult.takwimReminders.length})
                      </button>
                    )}
                  </div>

                  {/* Preview Table Content */}
                  <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-2xl">
                    {importPreviewTab === 'JR' && (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 text-slate-600 font-black uppercase text-[10px] border-b border-slate-200">
                            <th className="py-2 px-3">Kod</th>
                            <th className="py-2 px-3">Bidang</th>
                            <th className="py-2 px-3">Jawatankuasa Induk (JK)</th>
                            <th className="py-2 px-3">Jawatan Rasmi (JR)</th>
                            <th className="py-2 px-3">Beban</th>
                            <th className="py-2 px-3">Padanan Guru Dilantik</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-semibold">
                          {importParseResult.jrItems.map((it, idx) => (
                            <tr key={getMySGItemId(it, idx)}>
                              <td className="py-2 px-3 font-mono text-[11px] text-indigo-700 font-bold">
                                {it.kodMySG}
                              </td>
                              <td className="py-2 px-3 text-[10px] font-black">{it.pillar}</td>
                              <td className="py-2 px-3 text-slate-700">{it.jawatankuasaInduk}</td>
                              <td className="py-2 px-3 font-black text-slate-900">
                                {it.jawatanRasmi}
                              </td>
                              <td className="py-2 px-3 text-[11px]">
                                {it.tahapBeban} ({it.mataBeban}m)
                              </td>
                              <td className="py-2 px-3">
                                {it.assignedTeacherName ? (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-black">
                                    ✓ {it.assignedTeacherName}
                                  </span>
                                ) : it.catatan ? (
                                  <span className="text-[10px] text-amber-700">
                                    Catatan: {it.catatan}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-400">-</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}

                    {importPreviewTab === 'JK' && (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 text-slate-600 font-black uppercase text-[10px] border-b border-slate-200">
                            <th className="py-2 px-3">Bil</th>
                            <th className="py-2 px-3">Bidang</th>
                            <th className="py-2 px-3">Jawatankuasa Induk Unik (JK)</th>
                            <th className="py-2 px-3">Senarai Jawatan Rasmi (JR) Di Bawah JK Ini</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-semibold">
                          {importParseResult.groupedJK.map((g, idx) => (
                            <tr key={g.indukKey}>
                              <td className="py-2 px-3 font-bold text-slate-500">{idx + 1}</td>
                              <td className="py-2 px-3 text-[10px] font-black">{g.pillar}</td>
                              <td className="py-2 px-3 font-black text-teal-900">
                                {g.jawatankuasaInduk}
                              </td>
                              <td className="py-2 px-3 text-[11px] text-slate-700">
                                {g.jrPositions.map((j) => j.jawatanRasmi).join(' · ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}

                    {importPreviewTab === 'TAKWIM' && (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 text-slate-600 font-black uppercase text-[10px] border-b border-slate-200">
                            <th className="py-2 px-3">Tarikh</th>
                            <th className="py-2 px-3">Bidang</th>
                            <th className="py-2 px-3">Tajuk Peringatan</th>
                            <th className="py-2 px-3">Jawatankuasa Induk</th>
                            <th className="py-2 px-3">Tindakan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-semibold">
                          {importParseResult.takwimReminders.map((rem) => (
                            <tr key={rem.id}>
                              <td className="py-2 px-3 font-mono text-[11px]">{rem.dueDate}</td>
                              <td className="py-2 px-3 text-[10px] font-black">{rem.pillar}</td>
                              <td className="py-2 px-3 font-bold text-slate-900">{rem.title}</td>
                              <td className="py-2 px-3 text-slate-700">{rem.jawatankuasaInduk}</td>
                              <td className="py-2 px-3 text-indigo-700">{rem.tindakanLabel}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  {/* Two Confirmation Buttons: Kemas Kini Katalog Sahaja vs Ganti Semua */}
                  <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => handleConfirmImport('CATALOG_ONLY')}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-md"
                    >
                      <Layers className="w-4 h-4" />
                      <span>Kemas Kini Katalog Sahaja (Kekalkan Lantikan Sedia Ada)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleConfirmImport('REPLACE_ALL')}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-md"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Ganti Semua (Import Penuh Katalog &amp; Lantikan)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: JANA SURAT LANTIKAN RASMI MYSG (INDIVIDU / JK / PUKAL)       */}
      {/* ===================================================================== */}
      {showSuratModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-slate-50 rounded-3xl border border-slate-300 shadow-2xl max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0 print:hidden">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
                  <ScrollText className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                    Penjana Surat Lantikan Rasmi MySG KPM · Sesi {effectiveSession}
                  </div>
                  <h4 className="text-sm sm:text-base font-black">
                    {displaySchoolName} ({activeSchoolCode || 'YCC3404'})
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSuratModal(false)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white text-xs font-black flex items-center gap-1 cursor-pointer transition"
              >
                <X className="w-4 h-4" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1">
              <ModuleSuratLantikan
                mysgItems={items}
                personnel={personnel}
                academicYear={effectiveSession}
                availableYears={availableYears}
                onAcademicYearChange={onSelectAcademicYear}
                schoolCode={activeSchoolCode || 'YCC3404'}
                schoolName={displaySchoolName}
                principalName={
                  personnel.find(
                    (p) =>
                      String((p as any).category || '').toUpperCase() === 'PRINCIPAL' ||
                      /\bGURU\s+BESAR\b|^GB$/i.test(String(p.position || (p as any).role || ''))
                  )?.name || 'TEO YANG MING'
                }
                initialViewMode={suratModalMode}
                initialTeacherKey={suratTargetTeacherKey}
                initialCommitteeKey={suratTargetCommitteeKey}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MySGJawatankuasaTab;
