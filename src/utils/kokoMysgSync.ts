import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import {
  db,
  isFirestoreWriteQuotaExhausted,
  markFirestoreWriteQuotaExhausted,
} from '../lib/firebase';
import {
  MySGAhliItem,
  MySGJawatankuasaItem,
  getKokoCategoryFromMysgItem,
  isKokoUnitPenyelarasItem,
  mergeMySGCatalogWithSaved,
  normalizeMySGItemsJKAhli,
} from './mysgJawatankuasaCatalog';
import { belongsToSchool, scopedDocId } from './schoolTenant';
import { deepSanitizeFirestore } from './sanitizeFirestore';

export type KokoUnitCategory = 'uniform' | 'club' | 'sport';

export interface KokoGroupLike {
  id?: string;
  name: string;
  category: KokoUnitCategory;
  academicYear?: string;
  schoolCode?: string;
}

export interface KokoTeacherRef {
  id?: string;
  name: string;
}

export interface KokoCommitteeRecord {
  ketuaGuruPenasihat?: string;
  guruPenasihat?: string[];
  academicYear?: string;
  groupId?: string;
  groupName?: string;
  category?: KokoUnitCategory;
  [key: string]: any;
}

interface CategorySlotSpec {
  category: KokoUnitCategory;
  idPrefix: string;
  kodMySG: string;
  jawatankuasaInduk: string;
  titlePrefix: string;
  skpmStandardRef: string;
}

const KOKO_CATEGORY_SLOT_SPECS: Record<KokoUnitCategory, CategorySlotSpec> = {
  uniform: {
    category: 'uniform',
    idPrefix: 'KOKURIKULUM_UB',
    kodMySG: 'PM02 [UNIT BERUNIFORM]',
    jawatankuasaInduk: 'JK Unit Badan Beruniform Sekolah',
    titlePrefix: 'Penyelaras Unit Badan Beruniform',
    skpmStandardRef: 'SKPM Standard 3.2.3.1 — Pengurusan Badan Beruniform',
  },
  club: {
    category: 'club',
    idPrefix: 'KOKURIKULUM_KP',
    kodMySG: 'PM03 [KELAB & PERSATUAN]',
    jawatankuasaInduk: 'JK Unit Kelab dan Persatuan Sekolah',
    titlePrefix: 'Penyelaras Unit Kelab dan Persatuan',
    skpmStandardRef: 'SKPM Standard 3.2.2.1 — Pengurusan Kelab dan Persatuan',
  },
  sport: {
    category: 'sport',
    idPrefix: 'KOKURIKULUM_SP',
    kodMySG: 'PM04 [SUKAN & PERMAINAN]',
    jawatankuasaInduk: 'JK Unit Sukan dan Permainan (1M1S)',
    titlePrefix: 'Penyelaras Unit Sukan dan Permainan (1M1S)',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 — Pengurusan Unit Sukan dan Permainan (1M1S)',
  },
};

function normalizeUpper(value?: string | null): string {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function getKokoCommitteeDocId(
  schoolCode: string,
  groupIdOrName: string,
  academicYear: string = '2026'
): string {
  const aySlug = (academicYear || '2026').trim().replace(/\//g, '-');
  return scopedDocId(schoolCode, `${groupIdOrName}_${aySlug}`);
}

/**
 * Resolves a unit's committee document for the active `academicYear`,
 * keeping legacy unscoped (`scopedDocId(schoolCode, groupId)`) fallback ONLY for Sesi 2026.
 */
export function resolveKokoCommitteeRecord(
  committees: Record<string, KokoCommitteeRecord>,
  schoolCode: string,
  groupId: string,
  groupName: string | undefined,
  academicYear: string = '2026'
): KokoCommitteeRecord | null {
  const ay = (academicYear || '2026').trim();
  const aySlug = ay.replace(/\//g, '-');

  const yearKeys = [
    scopedDocId(schoolCode, `${groupId}_${aySlug}`),
    `${groupId}_${aySlug}`,
    ...(groupName
      ? [scopedDocId(schoolCode, `${groupName}_${aySlug}`), `${groupName}_${aySlug}`]
      : []),
  ];

  for (const key of yearKeys) {
    if (key && committees[key]) return committees[key];
  }

  // Fallback for legacy 2026 records created before year-scoping was added
  if (ay === '2026' || ay.startsWith('2026')) {
    const legacyKeys = [
      scopedDocId(schoolCode, groupId),
      groupId,
      ...(groupName ? [scopedDocId(schoolCode, groupName), groupName] : []),
    ];
    for (const key of legacyKeys) {
      const rec = key ? committees[key] : undefined;
      if (rec && (!rec.academicYear || rec.academicYear === ay || rec.academicYear.startsWith('2026'))) {
        return rec;
      }
    }
  }

  // Final scan fallback by embedded groupId / groupName when doc key differs (e.g. random Firestore group ID vs unit name)
  const targetIdU = normalizeUpper(groupId);
  const targetNameU = normalizeUpper(groupName);
  const matchesRecYear = (rec: KokoCommitteeRecord): boolean => {
    const ry = String(rec.academicYear || '').trim();
    if (!ry) return ay === '2026' || ay.startsWith('2026');
    return ry === ay || (ay === '2026' && ry.startsWith('2026')) || (ry === '2026' && ay.startsWith('2026'));
  };

  for (const rec of Object.values(committees || {})) {
    if (!rec || !matchesRecYear(rec)) continue;
    const recIdU = normalizeUpper(rec.groupId);
    const recNameU = normalizeUpper(rec.groupName);
    if (
      (targetIdU && (recIdU === targetIdU || recNameU === targetIdU)) ||
      (targetNameU && (recNameU === targetNameU || recIdU === targetNameU))
    ) {
      return rec;
    }
  }

  return null;
}

function resolveTeacherIdentity(
  teacherNameRaw: string,
  teachers: KokoTeacherRef[]
): { teacherId: string; teacherName: string } {
  const nameUpper = normalizeUpper(teacherNameRaw);
  if (!nameUpper) return { teacherId: '', teacherName: '' };

  const matched = teachers.find((t) => normalizeUpper(t.name) === nameUpper);
  return {
    teacherId: matched?.id?.trim() || nameUpper,
    teacherName: nameUpper,
  };
}

export function extractKokoUnitNameFromItem(
  item: Pick<MySGJawatankuasaItem, 'kokoUnitName' | 'catatan'>
): string {
  if (item.kokoUnitName && item.kokoUnitName.trim()) {
    return item.kokoUnitName.trim();
  }
  const catatan = String(item.catatan || '').trim();
  const m = catatan.match(/^Unit\s*:\s*(.+)$/i);
  return m ? m[1].trim() : '';
}

function reconcileCategorySyncedAhliPool(
  baseItems: MySGJawatankuasaItem[],
  spec: CategorySlotSpec,
  coAdvisorPool: Map<string, MySGAhliItem>
): number {
  const primarySlotIdx = baseItems.findIndex(
    (it) =>
      it.pillar === 'KOKURIKULUM' &&
      normalizeUpper(it.jawatanRasmi) === `${spec.titlePrefix} 1`.toUpperCase()
  );
  if (primarySlotIdx === -1) return 0;

  const prevSyncedKeys = new Set<string>();
  const preservedManualAhli: MySGAhliItem[] = [];

  baseItems.forEach((it) => {
    if (normalizeUpper(it.jawatankuasaInduk) !== normalizeUpper(spec.jawatankuasaInduk)) return;
    (it.kokoSyncedAhliKeys || []).forEach((k) => prevSyncedKeys.add(normalizeUpper(k)));
  });

  baseItems.forEach((it) => {
    if (normalizeUpper(it.jawatankuasaInduk) !== normalizeUpper(spec.jawatankuasaInduk)) return;
    (it.ahliList || []).forEach((a) => {
      const nameKey = normalizeUpper(a.teacherName || a.teacherId);
      if (!nameKey || prevSyncedKeys.has(nameKey)) return;
      if (!preservedManualAhli.some((p) => normalizeUpper(p.teacherName) === nameKey)) {
        preservedManualAhli.push({
          teacherId: a.teacherId || nameKey,
          teacherName: nameKey,
        });
      }
    });
    it.ahliList = [];
    it.kokoSyncedAhliKeys = [];
  });

  const mergedAhliMap = new Map<string, MySGAhliItem>();
  preservedManualAhli.forEach((a) => mergedAhliMap.set(normalizeUpper(a.teacherName), a));
  const newSyncedKeys: string[] = [];
  coAdvisorPool.forEach((a, key) => {
    mergedAhliMap.set(key, a);
    newSyncedKeys.push(key);
  });

  baseItems[primarySlotIdx].ahliList = Array.from(mergedAhliMap.values());
  baseItems[primarySlotIdx].kokoSyncedAhliKeys = newSyncedKeys;
  return newSyncedKeys.length;
}

/**
 * Re-reconciles category JK Induk `ahliList` & `kokoSyncedAhliKeys` from per-unit `kokoPenasihatBersama`
 * whenever a user edits Ketua Penasihat or Penasihat Bersama 1/2 directly inside MySG Jawatankuasa Tab.
 */
export function reconcileKokoCategoryAhliFromUnits(
  items: MySGJawatankuasaItem[],
  category: KokoUnitCategory
): MySGJawatankuasaItem[] {
  const spec = KOKO_CATEGORY_SLOT_SPECS[category];
  const baseItems: MySGJawatankuasaItem[] = items.map((it) => ({
    ...it,
    ahliList: Array.isArray(it.ahliList) ? [...it.ahliList] : [],
    kokoSyncedAhliKeys: Array.isArray(it.kokoSyncedAhliKeys) ? [...it.kokoSyncedAhliKeys] : [],
    ...(Array.isArray(it.kokoPenasihatBersama)
      ? { kokoPenasihatBersama: [...it.kokoPenasihatBersama] }
      : {}),
  }));

  const coAdvisorPool = new Map<string, MySGAhliItem>();
  baseItems.forEach((it) => {
    if (!isKokoUnitPenyelarasItem(it)) return;
    if (getKokoCategoryFromMysgItem(it) !== category) return;
    const ketuaId = String(it.assignedTeacherId || '').trim();
    const ketuaName = normalizeUpper(it.assignedTeacherName);
    (it.kokoPenasihatBersama || []).forEach((co) => {
      const cName = normalizeUpper(co.teacherName);
      const cId = String(co.teacherId || '').trim() || cName;
      if (!cName && !cId) return;
      if ((ketuaId && cId === ketuaId) || (ketuaName && cName === ketuaName)) return;
      const poolKey = cName || cId;
      if (!coAdvisorPool.has(poolKey)) {
        coAdvisorPool.set(poolKey, {
          teacherId: cId,
          teacherName: cName || cId,
        });
      }
    });
  });

  reconcileCategorySyncedAhliPool(baseItems, spec, coAdvisorPool);
  return normalizeMySGItemsJKAhli(baseItems);
}

/**
 * Pure synchronization engine: maps Kokurikulum unit `Ketua Guru Penasihat` (JR Penyelaras slots)
 * and `Guru Penasihat (Bersama)` (both per-unit `kokoPenasihatBersama` and JK AJK members)
 * onto MySG Jawatankuasa items while preserving manual Master Data appointments on unrelated slots.
 */
export function applyKokoCommitteesToMySGItems(params: {
  mysgItems: MySGJawatankuasaItem[];
  groups: KokoGroupLike[];
  committeesByKey: Record<string, KokoCommitteeRecord>;
  schoolCode: string;
  academicYear: string;
  teachers: KokoTeacherRef[];
}): {
  items: MySGJawatankuasaItem[];
  updatedJrSlots: number;
  syncedAhliCount: number;
} {
  const { mysgItems, groups, committeesByKey, schoolCode, academicYear, teachers } = params;
  const baseItems: MySGJawatankuasaItem[] = mergeMySGCatalogWithSaved(mysgItems).map((it) => ({
    ...it,
    ahliList: Array.isArray(it.ahliList) ? [...it.ahliList] : [],
    kokoSyncedAhliKeys: Array.isArray(it.kokoSyncedAhliKeys) ? [...it.kokoSyncedAhliKeys] : [],
    ...(Array.isArray(it.kokoPenasihatBersama)
      ? { kokoPenasihatBersama: [...it.kokoPenasihatBersama] }
      : {}),
  }));

  let updatedJrSlots = 0;
  let syncedAhliCount = 0;

  const yearGroups = filterKokoGroupsForYear(groups, academicYear);

  (['uniform', 'club', 'sport'] as KokoUnitCategory[]).forEach((category) => {
    const spec = KOKO_CATEGORY_SLOT_SPECS[category];
    const catGroups = yearGroups.filter((g) => g.category === category);

    // Find the 6 canonical slot indices for this category inside baseItems
    const slotIndices: Array<{ slot: number; idx: number }> = [];
    for (let slot = 1; slot <= 6; slot++) {
      const targetTitleUpper = `${spec.titlePrefix} ${slot}`.toUpperCase();
      const idx = baseItems.findIndex(
        (it) =>
          it.pillar === 'KOKURIKULUM' &&
          normalizeUpper(it.jawatanRasmi) === targetTitleUpper
      );
      if (idx !== -1) {
        slotIndices.push({ slot, idx });
      }
    }

    const assignedSlotIdxSet = new Set<number>();
    const coAdvisorPool = new Map<string, MySGAhliItem>();

    // First pass: resolve each unit's committee record and pair with existing linked slot (by kokoGroupId / kokoUnitName)
    const unitStates = catGroups.map((g) => {
      const rawGroupId = g.id || g.name;
      const rec = resolveKokoCommitteeRecord(
        committeesByKey,
        schoolCode,
        rawGroupId,
        g.name,
        academicYear
      );
      const ketuaName = String(rec?.ketuaGuruPenasihat || '').trim();
      const ketuaUpper = normalizeUpper(ketuaName);
      const rawCoAdvisors = Array.isArray(rec?.guruPenasihat) ? rec!.guruPenasihat : [];

      const coAdvisorMap = new Map<string, MySGAhliItem>();
      rawCoAdvisors.forEach((tName) => {
        const resolved = resolveTeacherIdentity(tName, teachers);
        if (!resolved.teacherName) return;
        if (ketuaUpper && resolved.teacherName === ketuaUpper) return;
        if (!coAdvisorMap.has(resolved.teacherName)) {
          coAdvisorMap.set(resolved.teacherName, resolved);
        }
        coAdvisorPool.set(resolved.teacherName, resolved);
      });
      const coAdvisorItems = Array.from(coAdvisorMap.values());

      const existingLinked = slotIndices.find(({ idx }) => {
        if (assignedSlotIdxSet.has(idx)) return false;
        const it = baseItems[idx];
        const linkedGroup = normalizeUpper(it.kokoGroupId);
        const linkedUnit = normalizeUpper(extractKokoUnitNameFromItem(it));
        return (
          (linkedGroup && linkedGroup === normalizeUpper(rawGroupId)) ||
          (linkedUnit && linkedUnit === normalizeUpper(g.name))
        );
      });

      if (existingLinked) {
        assignedSlotIdxSet.add(existingLinked.idx);
      }

      return {
        group: g,
        rawGroupId,
        ketuaName,
        coAdvisorItems,
        matchedSlotIdx: existingLinked ? existingLinked.idx : -1,
      };
    });

    // Second pass: allocate unlinked units with an appointed Ketua OR Penasihat Bersama to free slots
    unitStates.forEach((st) => {
      if (st.matchedSlotIdx !== -1 || (!st.ketuaName && st.coAdvisorItems.length === 0)) return;
      const freeSlot = slotIndices.find(({ idx }) => {
        if (assignedSlotIdxSet.has(idx)) return false;
        const it = baseItems[idx];
        return (
          !String(it.assignedTeacherName || '').trim() &&
          !(Array.isArray(it.kokoPenasihatBersama) && it.kokoPenasihatBersama.length > 0) &&
          !extractKokoUnitNameFromItem(it)
        );
      });
      if (freeSlot) {
        assignedSlotIdxSet.add(freeSlot.idx);
        st.matchedSlotIdx = freeSlot.idx;
      }
    });

    // Apply unit Ketua Guru Penasihat & per-unit Penasihat Bersama onto matched slots (or append >6 unit slots)
    unitStates.forEach((st, uIdx) => {
      const resolvedKetua = resolveTeacherIdentity(st.ketuaName, teachers);
      const hasAnyTeacher = Boolean(resolvedKetua.teacherName) || st.coAdvisorItems.length > 0;

      if (st.matchedSlotIdx !== -1) {
        const target = baseItems[st.matchedSlotIdx];
        target.assignedTeacherId = resolvedKetua.teacherId;
        target.assignedTeacherName = resolvedKetua.teacherName;
        if (hasAnyTeacher) {
          target.kokoUnitName = st.group.name;
          target.kokoGroupId = st.rawGroupId;
          target.kokoCategory = category;
          target.catatan = `Unit: ${st.group.name}`;
          target.kokoPenasihatBersama = st.coAdvisorItems;
          updatedJrSlots += 1;
        } else {
          // Cleared in Kokurikulum -> release slot link cleanly
          delete target.kokoUnitName;
          delete target.kokoGroupId;
          delete target.kokoCategory;
          target.kokoPenasihatBersama = [];
          if (/^Unit\s*:/i.test(String(target.catatan || '').trim())) {
            target.catatan = '';
          }
        }
      } else if (hasAnyTeacher) {
        // Fallback when >6 units exist in a category: create/update an overflow slot
        const extraId = `${spec.idPrefix}_EXTRA_${uIdx + 1}_${st.rawGroupId}`;
        const existingExtraIdx = baseItems.findIndex(
          (it) =>
            it.id === extraId ||
            (normalizeUpper(it.kokoGroupId) === normalizeUpper(st.rawGroupId) &&
              it.kokoCategory === category)
        );
        const extraItem: MySGJawatankuasaItem = {
          id: extraId,
          kodMySG: spec.kodMySG,
          pillar: 'KOKURIKULUM',
          jawatankuasaInduk: spec.jawatankuasaInduk,
          jawatanRasmi: `Penyelaras Unit — ${st.group.name}`,
          tahapBeban: 'RINGAN',
          mataBeban: 1,
          skpmBucket: 'Std 3.2',
          skpmStandardRef: spec.skpmStandardRef,
          deskripsiTugas: `Menyelaras aktiviti, perjumpaan mingguan serta rekod PAJSK unit ${st.group.name}.`,
          catatan: `Unit: ${st.group.name}`,
          kokoUnitName: st.group.name,
          kokoGroupId: st.rawGroupId,
          kokoCategory: category,
          assignedTeacherId: resolvedKetua.teacherId,
          assignedTeacherName: resolvedKetua.teacherName,
          kokoPenasihatBersama: st.coAdvisorItems,
          ahliList: [],
          kokoSyncedAhliKeys: [],
          isOptionalSlot: true,
        };
        if (existingExtraIdx !== -1) {
          baseItems[existingExtraIdx] = { ...baseItems[existingExtraIdx], ...extraItem };
        } else {
          const lastCatIdx =
            slotIndices.length > 0 ? slotIndices[slotIndices.length - 1].idx : baseItems.length - 1;
          baseItems.splice(lastCatIdx + 1, 0, extraItem);
        }
        updatedJrSlots += 1;
      }
    });

    // Clean up any overflow extra items whose unit was removed or cleared
    for (let i = baseItems.length - 1; i >= 0; i--) {
      const it = baseItems[i];
      if (it.id && it.id.startsWith(`${spec.idPrefix}_EXTRA_`)) {
        const stillAssigned = unitStates.some(
          (st) =>
            (Boolean(st.ketuaName) || st.coAdvisorItems.length > 0) &&
            normalizeUpper(st.rawGroupId) === normalizeUpper(it.kokoGroupId)
        );
        if (!stillAssigned) {
          baseItems.splice(i, 1);
        }
      }
    }

    // Reconcile JK Induk co-advisors (`Guru Penasihat (Bersama)`) into Slot 1's `ahliList`
    syncedAhliCount += reconcileCategorySyncedAhliPool(baseItems, spec, coAdvisorPool);
  });

  const normalized = normalizeMySGItemsJKAhli(baseItems);
  return {
    items: normalized,
    updatedJrSlots,
    syncedAhliCount,
  };
}

/**
 * Loads current MySG catalog for `schoolCode` + `academicYear`, applies all Kokurikulum
 * committee teacher appointments, and persists back to `mysg_catalog` (plus companion
 * `school_config` / `school_governance` mirrors).
 */
export async function syncKokoCommitteesToMySGFirestore(params: {
  schoolCode: string;
  academicYear: string;
  groups: KokoGroupLike[];
  committeesByKey: Record<string, KokoCommitteeRecord>;
  teachers: KokoTeacherRef[];
  updatedBy?: string;
}): Promise<{
  ok: boolean;
  mysgDocId: string;
  updatedJrSlots: number;
  syncedAhliCount: number;
  items: MySGJawatankuasaItem[];
  message: string;
}> {
  const resolvedSchoolCode = (params.schoolCode || 'YCC3404').trim() || 'YCC3404';
  const ay = (params.academicYear || '2026').trim() || '2026';
  const aySlug = ay.replace(/\//g, '-');
  const mysgPrimaryDocId = `${resolvedSchoolCode}_${aySlug}`;
  const legacyConfigDocId = `mysg_catalog_${resolvedSchoolCode}_${aySlug}`;
  const directGovDocId = `mysg_jawatankuasa_${aySlug}`;
  const govDocId = scopedDocId(resolvedSchoolCode, `mysg_jawatankuasa_${aySlug}`);

  if (isFirestoreWriteQuotaExhausted()) {
    return {
      ok: false,
      mysgDocId: mysgPrimaryDocId,
      updatedJrSlots: 0,
      syncedAhliCount: 0,
      items: [],
      message: 'Kuota penulisan Firestore penuh buat sementara; penyegerakan MySG ditangguhkan.',
    };
  }

  try {
    const [primarySnap, configSnap, directGovSnap, govSnap] = await Promise.all([
      getDoc(doc(db, 'mysg_catalog', mysgPrimaryDocId)).catch(() => null),
      getDoc(doc(db, 'school_config', legacyConfigDocId)).catch(() => null),
      getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
      getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
    ]);

    const existingItems: MySGJawatankuasaItem[] | null =
      primarySnap?.exists() && Array.isArray(primarySnap.data()?.items) && primarySnap.data().items.length > 0
        ? (primarySnap.data().items as MySGJawatankuasaItem[])
        : configSnap?.exists() && Array.isArray(configSnap.data()?.items) && configSnap.data().items.length > 0
        ? (configSnap.data().items as MySGJawatankuasaItem[])
        : directGovSnap?.exists() && Array.isArray(directGovSnap.data()?.items) && directGovSnap.data().items.length > 0
        ? (directGovSnap.data().items as MySGJawatankuasaItem[])
        : govSnap?.exists() && Array.isArray(govSnap.data()?.items) && govSnap.data().items.length > 0
        ? (govSnap.data().items as MySGJawatankuasaItem[])
        : null;

    const synced = applyKokoCommitteesToMySGItems({
      mysgItems: existingItems || [],
      groups: params.groups,
      committeesByKey: params.committeesByKey,
      schoolCode: resolvedSchoolCode,
      academicYear: ay,
      teachers: params.teachers,
    });

    const nowIso = new Date().toISOString();
    const payload = deepSanitizeFirestore({
      id: mysgPrimaryDocId,
      schoolCode: resolvedSchoolCode,
      academicYear: ay,
      sesi: aySlug,
      type: 'MYSG_JAWATANKUASA_V5',
      items: synced.items,
      updatedBy: params.updatedBy || 'kokurikulum_sync',
      updatedAt: nowIso,
    });

    await setDoc(doc(db, 'mysg_catalog', mysgPrimaryDocId), payload);

    await Promise.all([
      setDoc(doc(db, 'school_config', legacyConfigDocId), {
        ...payload,
        id: legacyConfigDocId,
      }).catch(() => null),
      setDoc(doc(db, 'school_governance', directGovDocId), {
        ...payload,
        id: directGovDocId,
      }).catch(() => null),
      setDoc(doc(db, 'school_governance', govDocId), {
        ...payload,
        id: govDocId,
      }).catch(() => null),
    ]);

    return {
      ok: true,
      mysgDocId: mysgPrimaryDocId,
      updatedJrSlots: synced.updatedJrSlots,
      syncedAhliCount: synced.syncedAhliCount,
      items: synced.items,
      message: `Disegerakkan ke Master Data (Jawatankuasa MySG) & Surat Lantikan bagi Sesi ${ay}.`,
    };
  } catch (err: any) {
    markFirestoreWriteQuotaExhausted(err);
    return {
      ok: false,
      mysgDocId: mysgPrimaryDocId,
      updatedJrSlots: 0,
      syncedAhliCount: 0,
      items: [],
      message: `Gagal menyegerak ke MySG: ${err?.message || 'Ralat rangkaian'}`,
    };
  }
}

export function matchesKokoGroupAcademicYear(
  groupYear: string | undefined | null,
  targetAcademicYear: string
): boolean {
  const gy = String(groupYear || '').trim();
  const ty = String(targetAcademicYear || '2026').trim() || '2026';
  if (!gy) return true; // Legacy unscoped group shared across sessions
  if (gy === ty) return true;
  if (ty === '2026' && gy.startsWith('2026')) return true;
  if (gy === '2026' && ty.startsWith('2026')) return true;
  return false;
}

/**
 * Filters Kokurikulum units for a specific academicYear while remaining 100% backwards-compatible
 * with legacy `koko_groups` documents that do not store an `academicYear` field.
 * Deduplicates by (category + normalized unit name), preferring year-explicit entries.
 */
export function filterKokoGroupsForYear<T extends KokoGroupLike>(
  groups: T[],
  academicYear: string = '2026'
): T[] {
  const deduped = new Map<string, T>();
  const ty = String(academicYear || '2026').trim() || '2026';

  (groups || []).forEach((g) => {
    if (!g || !g.name || !g.category) return;
    if (!matchesKokoGroupAcademicYear(g.academicYear, ty)) return;
    const key = `${g.category}:${normalizeUpper(g.name)}`;
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, g);
      return;
    }
    const existingExplicit = Boolean(String(existing.academicYear || '').trim());
    const incomingExplicit = Boolean(String(g.academicYear || '').trim());
    if (!existingExplicit && incomingExplicit) {
      deduped.set(key, g);
    }
  });

  return Array.from(deduped.values());
}

export interface KokoYearCloneUnitPlan {
  category: KokoUnitCategory;
  unitName: string;
  sourceGroupId: string;
  targetGroupId: string;
  needsCreateGroup: boolean;
  sourceKetua: string;
  sourceCoAdvisors: string[];
  targetExistingKetua: string;
  targetExistingCoAdvisors: string[];
  mergedKetua: string;
  mergedCoAdvisors: string[];
  willUpdateCommittee: boolean;
}

export interface KokoYearCloneCategorySummary {
  totalUnits: number;
  newGroupsToCreate: number;
  unitsWithTeachers: number;
  ketuaCount: number;
  coAdvisorCount: number;
}

export interface KokoYearClonePlan {
  sourceYear: string;
  targetYear: string;
  units: KokoYearCloneUnitPlan[];
  countsByCategory: Record<KokoUnitCategory, KokoYearCloneCategorySummary>;
  totalUnits: number;
  totalNewGroups: number;
  totalUnitsWithTeachers: number;
  totalUpdatesNeeded: number;
}

function doesCommitteeMatchSourceYear(
  rec: KokoCommitteeRecord | undefined | null,
  sourceYear: string
): boolean {
  if (!rec) return false;
  const sy = String(sourceYear || '2026').trim() || '2026';
  const ry = String(rec.academicYear || '').trim();
  if (!ry) return sy === '2026' || sy.startsWith('2026');
  return ry === sy || (sy === '2026' && ry.startsWith('2026'));
}

function inferCategoryFromMysgItem(item: MySGJawatankuasaItem): KokoUnitCategory | null {
  if (item.kokoCategory === 'uniform' || item.kokoCategory === 'club' || item.kokoCategory === 'sport') {
    return item.kokoCategory;
  }
  const upperTitle = normalizeUpper(item.jawatanRasmi);
  const upperInduk = normalizeUpper(item.jawatankuasaInduk);
  const upperId = normalizeUpper(item.id);
  if (upperId.startsWith('KOKURIKULUM_UB') || upperTitle.includes('BADAN BERUNIFORM') || upperInduk.includes('BADAN BERUNIFORM')) {
    return 'uniform';
  }
  if (upperId.startsWith('KOKURIKULUM_KP') || upperTitle.includes('KELAB DAN PERSATUAN') || upperInduk.includes('KELAB DAN PERSATUAN')) {
    return 'club';
  }
  if (upperId.startsWith('KOKURIKULUM_SP') || upperTitle.includes('SUKAN DAN PERMAINAN') || upperInduk.includes('SUKAN DAN PERMAINAN')) {
    return 'sport';
  }
  return null;
}

/**
 * Builds a complete cross-year clone plan from `sourceYear` (default '2026') to `targetYear`
 * across all 3 categories (Unit Beruniform, Kelab & Persatuan, Sukan & Permainan), preserving
 * both Ketua Guru Penasihat and Guru Penasihat Bersama without duplicating shared `koko_groups`.
 */
export function buildKokoYearClonePlan(params: {
  groups: KokoGroupLike[];
  committeesByKey: Record<string, KokoCommitteeRecord>;
  schoolCode: string;
  sourceYear: string;
  targetYear: string;
  sourceMysgItems?: MySGJawatankuasaItem[];
  mode?: 'overwrite' | 'fill-empty';
}): KokoYearClonePlan {
  const {
    groups,
    committeesByKey,
    schoolCode,
    sourceYear,
    targetYear,
    sourceMysgItems = [],
    mode = 'overwrite',
  } = params;

  const sy = String(sourceYear || '2026').trim() || '2026';
  const ty = String(targetYear || '2027').trim() || '2027';

  const sourceGroups = filterKokoGroupsForYear(groups, sy);
  const targetGroups = filterKokoGroupsForYear(groups, ty);

  // Collect canonical source units across all 3 categories from groups + source committees + source MySG fallback
  const sourceUnitsMap = new Map<
    string,
    { category: KokoUnitCategory; unitName: string; sourceGroupId: string }
  >();

  sourceGroups.forEach((g) => {
    const key = `${g.category}:${normalizeUpper(g.name)}`;
    if (!sourceUnitsMap.has(key)) {
      sourceUnitsMap.set(key, {
        category: g.category,
        unitName: g.name.trim(),
        sourceGroupId: (g.id || g.name).trim(),
      });
    }
  });

  Object.entries(committeesByKey || {}).forEach(([docKey, rec]) => {
    if (!rec || !doesCommitteeMatchSourceYear(rec, sy)) return;
    const cat = rec.category;
    if (cat !== 'uniform' && cat !== 'club' && cat !== 'sport') return;
    const unitName = String(rec.groupName || rec.groupId || '').trim();
    if (!unitName) return;
    const key = `${cat}:${normalizeUpper(unitName)}`;
    if (!sourceUnitsMap.has(key)) {
      sourceUnitsMap.set(key, {
        category: cat,
        unitName,
        sourceGroupId: String(rec.groupId || docKey || unitName).trim(),
      });
    }
  });

  (sourceMysgItems || []).forEach((it) => {
    if (it.pillar !== 'KOKURIKULUM') return;
    const cat = inferCategoryFromMysgItem(it);
    if (!cat) return;
    const unitName = extractKokoUnitNameFromItem(it);
    if (!unitName) return;
    const key = `${cat}:${normalizeUpper(unitName)}`;
    if (!sourceUnitsMap.has(key)) {
      sourceUnitsMap.set(key, {
        category: cat,
        unitName,
        sourceGroupId: String(it.kokoGroupId || unitName).trim(),
      });
    }
  });

  const units: KokoYearCloneUnitPlan[] = [];
  const countsByCategory: Record<KokoUnitCategory, KokoYearCloneCategorySummary> = {
    uniform: { totalUnits: 0, newGroupsToCreate: 0, unitsWithTeachers: 0, ketuaCount: 0, coAdvisorCount: 0 },
    club: { totalUnits: 0, newGroupsToCreate: 0, unitsWithTeachers: 0, ketuaCount: 0, coAdvisorCount: 0 },
    sport: { totalUnits: 0, newGroupsToCreate: 0, unitsWithTeachers: 0, ketuaCount: 0, coAdvisorCount: 0 },
  };

  const categoryOrder: Record<KokoUnitCategory, number> = { uniform: 0, club: 1, sport: 2 };
  const sortedSourceUnits = Array.from(sourceUnitsMap.values()).sort((a, b) => {
    const catDiff = categoryOrder[a.category] - categoryOrder[b.category];
    return catDiff !== 0 ? catDiff : a.unitName.localeCompare(b.unitName);
  });

  sortedSourceUnits.forEach((src) => {
    const srcRec = resolveKokoCommitteeRecord(
      committeesByKey,
      schoolCode,
      src.sourceGroupId,
      src.unitName,
      sy
    );

    const matchedMysg =
      sourceMysgItems.length > 0
        ? sourceMysgItems.find((it) => {
            if (it.pillar !== 'KOKURIKULUM') return false;
            const cat = inferCategoryFromMysgItem(it);
            if (cat !== src.category) return false;
            const itemUnit = normalizeUpper(extractKokoUnitNameFromItem(it));
            const itemGroupId = normalizeUpper(it.kokoGroupId);
            return (
              (itemGroupId && itemGroupId === normalizeUpper(src.sourceGroupId)) ||
              (itemUnit && itemUnit === normalizeUpper(src.unitName))
            );
          })
        : undefined;

    let sourceKetua = normalizeUpper(srcRec?.ketuaGuruPenasihat);
    if (!sourceKetua && matchedMysg?.assignedTeacherName) {
      sourceKetua = normalizeUpper(matchedMysg.assignedTeacherName);
    }

    const rawSourceCo =
      Array.isArray(srcRec?.guruPenasihat) && srcRec!.guruPenasihat.length > 0
        ? srcRec!.guruPenasihat
        : Array.isArray(matchedMysg?.kokoPenasihatBersama)
        ? matchedMysg!.kokoPenasihatBersama.map((a) => a.teacherName)
        : [];

    const sourceCoAdvisors = Array.from(
      new Set(
        rawSourceCo
          .map((n) => normalizeUpper(n))
          .filter((n) => Boolean(n) && n !== sourceKetua)
      )
    );

    const existingTargetGroup = targetGroups.find(
      (tg) =>
        tg.category === src.category &&
        (normalizeUpper(tg.name) === normalizeUpper(src.unitName) ||
          (tg.id && normalizeUpper(tg.id) === normalizeUpper(src.sourceGroupId)))
    );

    const targetGroupId = existingTargetGroup
      ? String(existingTargetGroup.id || existingTargetGroup.name)
      : '';
    const needsCreateGroup = !existingTargetGroup;

    const targetRec = targetGroupId
      ? resolveKokoCommitteeRecord(
          committeesByKey,
          schoolCode,
          targetGroupId,
          src.unitName,
          ty
        )
      : null;

    const targetExistingKetua = normalizeUpper(targetRec?.ketuaGuruPenasihat);
    const targetExistingCoAdvisors = Array.from(
      new Set(
        (Array.isArray(targetRec?.guruPenasihat) ? targetRec!.guruPenasihat : [])
          .map((n) => normalizeUpper(n))
          .filter((n) => Boolean(n) && n !== targetExistingKetua)
      )
    );

    const mergedKetua =
      mode === 'fill-empty'
        ? targetExistingKetua || sourceKetua
        : sourceKetua || targetExistingKetua;

    const mergedCoAdvisors =
      mode === 'fill-empty'
        ? (targetExistingCoAdvisors.length > 0 ? targetExistingCoAdvisors : sourceCoAdvisors).filter(
            (n) => n !== mergedKetua
          )
        : (sourceCoAdvisors.length > 0 ? sourceCoAdvisors : targetExistingCoAdvisors).filter(
            (n) => n !== mergedKetua
          );

    const hasSourceTeachers = Boolean(sourceKetua) || sourceCoAdvisors.length > 0;
    const committeeChanged =
      mergedKetua !== targetExistingKetua ||
      mergedCoAdvisors.length !== targetExistingCoAdvisors.length ||
      mergedCoAdvisors.some((n, i) => targetExistingCoAdvisors[i] !== n);

    const willUpdateCommittee =
      hasSourceTeachers &&
      (mode === 'overwrite' ? committeeChanged || !targetRec : committeeChanged);

    const catSummary = countsByCategory[src.category];
    catSummary.totalUnits += 1;
    if (needsCreateGroup) catSummary.newGroupsToCreate += 1;
    if (hasSourceTeachers) catSummary.unitsWithTeachers += 1;
    if (sourceKetua) catSummary.ketuaCount += 1;
    catSummary.coAdvisorCount += sourceCoAdvisors.length;

    units.push({
      category: src.category,
      unitName: src.unitName,
      sourceGroupId: src.sourceGroupId,
      targetGroupId,
      needsCreateGroup,
      sourceKetua,
      sourceCoAdvisors,
      targetExistingKetua,
      targetExistingCoAdvisors,
      mergedKetua,
      mergedCoAdvisors,
      willUpdateCommittee,
    });
  });

  const totalUnits = units.length;
  const totalNewGroups = units.filter((u) => u.needsCreateGroup).length;
  const totalUnitsWithTeachers = units.filter(
    (u) => Boolean(u.sourceKetua) || u.sourceCoAdvisors.length > 0
  ).length;
  const totalUpdatesNeeded = units.filter(
    (u) => u.needsCreateGroup || u.willUpdateCommittee
  ).length;

  return {
    sourceYear: sy,
    targetYear: ty,
    units,
    countsByCategory,
    totalUnits,
    totalNewGroups,
    totalUnitsWithTeachers,
    totalUpdatesNeeded,
  };
}

/**
 * Hydrates missing per-unit `kokoPenasihatBersama` from Firestore `koko_groups` + `koko_committees`
 * onto legacy MySG items (where `kokoPenasihatBersama === undefined`) without overwriting explicitly saved arrays.
 */
export async function hydrateKokoPenasihatBersamaFromFirestore(params: {
  items: MySGJawatankuasaItem[];
  schoolCode: string;
  academicYear: string;
  teachers: KokoTeacherRef[];
}): Promise<{ items: MySGJawatankuasaItem[]; changed: boolean }> {
  const { items, schoolCode, academicYear, teachers } = params;
  const resolvedSchoolCode = (schoolCode || 'YCC3404').trim() || 'YCC3404';
  const ay = (academicYear || '2026').trim() || '2026';

  const needsHydration = items.some(
    (it) =>
      isKokoUnitPenyelarasItem(it) &&
      it.kokoPenasihatBersama === undefined &&
      Boolean(it.kokoGroupId || extractKokoUnitNameFromItem(it))
  );
  if (!needsHydration) {
    return { items, changed: false };
  }

  try {
    const [groupsSnap, commSnap] = await Promise.all([
      getDocs(collection(db, 'koko_groups')),
      getDocs(collection(db, 'koko_committees')),
    ]);

    const yearGroups = filterKokoGroupsForYear(
      groupsSnap.docs
        .filter((d) => belongsToSchool(d.data(), resolvedSchoolCode))
        .map((d) => ({ id: d.id, ...(d.data() as any) } as KokoGroupLike)),
      ay
    );

    const committeesMap: Record<string, KokoCommitteeRecord> = {};
    commSnap.docs
      .filter((d) => belongsToSchool(d.data(), resolvedSchoolCode))
      .forEach((d) => {
        committeesMap[d.id] = d.data() as KokoCommitteeRecord;
      });

    let changed = false;
    const updated = items.map((it) => {
      if (!isKokoUnitPenyelarasItem(it) || it.kokoPenasihatBersama !== undefined) {
        return it;
      }
      const cat = getKokoCategoryFromMysgItem(it);
      const unitName = extractKokoUnitNameFromItem(it);
      const matchedGroup = yearGroups.find(
        (g) =>
          (!cat || g.category === cat) &&
          ((it.kokoGroupId && normalizeUpper(g.id) === normalizeUpper(it.kokoGroupId)) ||
            (unitName && normalizeUpper(g.name) === normalizeUpper(unitName)))
      );
      const groupKey = (matchedGroup?.id || it.kokoGroupId || unitName || '').trim();
      const resolvedUnitName = (matchedGroup?.name || unitName || '').trim();
      if (!groupKey && !resolvedUnitName) return it;

      const rec = resolveKokoCommitteeRecord(
        committeesMap,
        resolvedSchoolCode,
        groupKey,
        resolvedUnitName,
        ay
      );
      if (!rec || !Array.isArray(rec.guruPenasihat) || rec.guruPenasihat.length === 0) {
        return it;
      }

      const ketuaUpper = normalizeUpper(it.assignedTeacherName || rec.ketuaGuruPenasihat);
      const coMap = new Map<string, MySGAhliItem>();
      rec.guruPenasihat.forEach((tName) => {
        const resolved = resolveTeacherIdentity(tName, teachers);
        if (!resolved.teacherName) return;
        if (ketuaUpper && resolved.teacherName === ketuaUpper) return;
        if (!coMap.has(resolved.teacherName)) {
          coMap.set(resolved.teacherName, resolved);
        }
      });

      const hydratedList = Array.from(coMap.values());
      if (hydratedList.length === 0) return it;
      changed = true;
      return {
        ...it,
        ...(matchedGroup?.id && !it.kokoGroupId ? { kokoGroupId: matchedGroup.id } : {}),
        ...(resolvedUnitName && !it.kokoUnitName ? { kokoUnitName: resolvedUnitName } : {}),
        ...(cat && !it.kokoCategory ? { kokoCategory: cat } : {}),
        kokoPenasihatBersama: hydratedList,
      };
    });

    if (!changed) return { items, changed: false };

    let reconciled = updated;
    (['uniform', 'club', 'sport'] as KokoUnitCategory[]).forEach((cat) => {
      reconciled = reconcileKokoCategoryAhliFromUnits(reconciled, cat);
    });
    return { items: reconciled, changed: true };
  } catch (err) {
    console.warn('Hydrate Kokurikulum Penasihat Bersama notice:', err);
    return { items, changed: false };
  }
}

/**
 * Explicitly pulls all Kokurikulum units (`Unit Beruniform`, `Kelab & Persatuan`, `Sukan & Permainan`),
 * `Ketua Guru Penasihat`, and `Guru Penasihat Bersama` from Firestore `koko_groups` + `koko_committees`
 * directly into the provided MySG Jawatankuasa items for `academicYear`.
 */
export async function pullKokoCommitteesIntoMySGItems(params: {
  items: MySGJawatankuasaItem[];
  schoolCode: string;
  academicYear: string;
  teachers: KokoTeacherRef[];
}): Promise<{
  ok: boolean;
  items: MySGJawatankuasaItem[];
  updatedJrSlots: number;
  pulledUnitsCount: number;
  pulledCoAdvisorCount: number;
  message: string;
}> {
  const resolvedSchoolCode = (params.schoolCode || 'YCC3404').trim() || 'YCC3404';
  const ay = (params.academicYear || '2026').trim() || '2026';

  try {
    const [groupsSnap, commSnap] = await Promise.all([
      getDocs(collection(db, 'koko_groups')),
      getDocs(collection(db, 'koko_committees')),
    ]);

    const rawGroups = groupsSnap.docs
      .filter((d) => belongsToSchool(d.data(), resolvedSchoolCode))
      .map((d) => ({ id: d.id, ...(d.data() as any) } as KokoGroupLike));

    const yearGroupsMap = new Map<string, KokoGroupLike>();
    filterKokoGroupsForYear(rawGroups, ay).forEach((g) => {
      yearGroupsMap.set(`${g.category}:${normalizeUpper(g.name)}`, g);
    });

    const committeesMap: Record<string, KokoCommitteeRecord> = {};
    commSnap.docs
      .filter((d) => belongsToSchool(d.data(), resolvedSchoolCode))
      .forEach((d) => {
        const data = d.data() as KokoCommitteeRecord;
        committeesMap[d.id] = data;

        const cat = data?.category;
        const unitLabel = String(data?.groupName || data?.groupId || '').trim();
        if (
          (cat === 'uniform' || cat === 'club' || cat === 'sport') &&
          unitLabel &&
          matchesKokoGroupAcademicYear(data.academicYear, ay)
        ) {
          const mapKey = `${cat}:${normalizeUpper(unitLabel)}`;
          if (!yearGroupsMap.has(mapKey)) {
            yearGroupsMap.set(mapKey, {
              id: String(data.groupId || unitLabel),
              name: unitLabel,
              category: cat,
              academicYear: data.academicYear || ay,
              schoolCode: resolvedSchoolCode,
            });
          }
        }
      });

    const mergedGroups = Array.from(yearGroupsMap.values());
    if (mergedGroups.length === 0) {
      return {
        ok: false,
        items: params.items,
        updatedJrSlots: 0,
        pulledUnitsCount: 0,
        pulledCoAdvisorCount: 0,
        message: `Tiada unit Kokurikulum atau rekod Guru Penasihat ditemui bagi Sesi ${ay}.`,
      };
    }

    const synced = applyKokoCommitteesToMySGItems({
      mysgItems: params.items,
      groups: mergedGroups,
      committeesByKey: committeesMap,
      schoolCode: resolvedSchoolCode,
      academicYear: ay,
      teachers: params.teachers,
    });

    const pulledUnitItems = synced.items.filter(
      (it) =>
        isKokoUnitPenyelarasItem(it) &&
        Boolean(it.assignedTeacherName || (it.kokoPenasihatBersama && it.kokoPenasihatBersama.length > 0))
    );
    const pulledCoAdvisorCount = pulledUnitItems.reduce(
      (acc, it) => acc + (Array.isArray(it.kokoPenasihatBersama) ? it.kokoPenasihatBersama.length : 0),
      0
    );

    return {
      ok: true,
      items: synced.items,
      updatedJrSlots: synced.updatedJrSlots,
      pulledUnitsCount: pulledUnitItems.length,
      pulledCoAdvisorCount,
      message: `Berjaya menarik ${pulledUnitItems.length} unit Kokurikulum (Ketua & ${pulledCoAdvisorCount} Guru Penasihat Bersama) daripada modul Kokurikulum bagi Sesi ${ay}. Sila klik "Simpan & Segerak 4-Arah" untuk menyimpan ke pangkalan data.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      items: params.items,
      updatedJrSlots: 0,
      pulledUnitsCount: 0,
      pulledCoAdvisorCount: 0,
      message: `Gagal menarik data Kokurikulum: ${err?.message || 'Ralat rangkaian'}`,
    };
  }
}

/**
 * Reverse-synchronizes edited Kokurikulum unit rows (`Ketua Penasihat` + `kokoPenasihatBersama`)
 * from Master Data (`MySGJawatankuasaTab`) back to Firestore `koko_committees` so Kokurikulum module,
 * Carta Organisasi, and Surat Lantikan stay identical.
 */
export async function syncMySGKokoUnitsToKokoCommittees(params: {
  items: MySGJawatankuasaItem[];
  schoolCode: string;
  academicYear: string;
}): Promise<number> {
  if (isFirestoreWriteQuotaExhausted()) return 0;

  const resolvedSchoolCode = (params.schoolCode || 'YCC3404').trim() || 'YCC3404';
  const ay = (params.academicYear || '2026').trim() || '2026';

  const linkedUnitItems = (params.items || []).filter(
    (it) =>
      isKokoUnitPenyelarasItem(it) &&
      Boolean(it.kokoGroupId || extractKokoUnitNameFromItem(it))
  );
  if (linkedUnitItems.length === 0) return 0;

  try {
    const [groupsSnap, commSnap] = await Promise.all([
      getDocs(collection(db, 'koko_groups')),
      getDocs(collection(db, 'koko_committees')),
    ]);

    const yearGroups = filterKokoGroupsForYear(
      groupsSnap.docs
        .filter((d) => belongsToSchool(d.data(), resolvedSchoolCode))
        .map((d) => ({ id: d.id, ...(d.data() as any) } as KokoGroupLike)),
      ay
    );

    const committeesMap: Record<string, KokoCommitteeRecord> = {};
    commSnap.docs
      .filter((d) => belongsToSchool(d.data(), resolvedSchoolCode))
      .forEach((d) => {
        committeesMap[d.id] = d.data() as KokoCommitteeRecord;
      });

    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    let updatedDocs = 0;

    for (const it of linkedUnitItems) {
      const cat = getKokoCategoryFromMysgItem(it);
      if (!cat) continue;
      const unitName = extractKokoUnitNameFromItem(it);
      const matchedGroup = yearGroups.find(
        (g) =>
          g.category === cat &&
          ((it.kokoGroupId && normalizeUpper(g.id) === normalizeUpper(it.kokoGroupId)) ||
            (unitName && normalizeUpper(g.name) === normalizeUpper(unitName)))
      );
      const rawGroupId = (matchedGroup?.id || it.kokoGroupId || unitName || '').trim();
      const resolvedUnitName = (matchedGroup?.name || unitName || rawGroupId).trim();
      if (!rawGroupId || !resolvedUnitName) continue;

      const existingRec = resolveKokoCommitteeRecord(
        committeesMap,
        resolvedSchoolCode,
        rawGroupId,
        resolvedUnitName,
        ay
      );

      const nextKetua = normalizeUpper(it.assignedTeacherName);
      const nextCoAdvisors = Array.from(
        new Set(
          (Array.isArray(it.kokoPenasihatBersama)
            ? it.kokoPenasihatBersama
            : (existingRec?.guruPenasihat || []).map((name) => ({ teacherId: '', teacherName: name }))
          )
            .map((a) => normalizeUpper(a.teacherName))
            .filter((n) => Boolean(n) && n !== nextKetua)
        )
      );

      const prevKetua = normalizeUpper(existingRec?.ketuaGuruPenasihat);
      const prevCo = Array.from(
        new Set(
          (Array.isArray(existingRec?.guruPenasihat) ? existingRec!.guruPenasihat : [])
            .map((n) => normalizeUpper(n))
            .filter((n) => Boolean(n) && n !== prevKetua)
        )
      );

      const isSame =
        Boolean(existingRec) &&
        prevKetua === nextKetua &&
        prevCo.length === nextCoAdvisors.length &&
        prevCo.every((n, idx) => nextCoAdvisors[idx] === n);

      if (isSame) continue;

      const docId = getKokoCommitteeDocId(resolvedSchoolCode, rawGroupId, ay);
      const payload = deepSanitizeFirestore({
        pengerusi: null,
        naibPengerusi: null,
        setiausaha: null,
        penolongSetiausaha: null,
        bendahari: null,
        penolongBendahari: null,
        ajkList: [],
        ...(existingRec || {}),
        schoolCode: resolvedSchoolCode,
        academicYear: ay,
        groupId: rawGroupId,
        groupName: resolvedUnitName,
        category: cat,
        ketuaGuruPenasihat: nextKetua,
        guruPenasihat: nextCoAdvisors,
        updatedAt: nowIso,
      });

      batch.set(doc(db, 'koko_committees', docId), payload, { merge: true });
      updatedDocs += 1;
    }

    if (updatedDocs > 0) {
      await batch.commit();
    }
    return updatedDocs;
  } catch (err: any) {
    markFirestoreWriteQuotaExhausted(err);
    console.warn('Reverse sync MySG -> koko_committees notice:', err);
    return 0;
  }
}
