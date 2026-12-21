import assert from 'node:assert/strict';
import {
  applyKokoCommitteesToMySGItems,
  buildKokoYearClonePlan,
  extractKokoUnitNameFromItem,
  filterKokoGroupsForYear,
  getKokoCommitteeDocId,
  resolveKokoCommitteeRecord,
} from '../src/utils/kokoMysgSync';
import {
  MYSG_DEFAULT_CATALOG,
  computeTeacherWorkloadRadar,
  mergeMySGCatalogWithSaved,
} from '../src/utils/mysgJawatankuasaCatalog';
import { buildCartaOrganisasiData } from '../src/utils/cartaOrganisasiHelper';
import type { PersonnelProfile } from '../src/types';

const schoolCode = 'YCC3404';

const teachers: PersonnelProfile[] = [
  { id: 't1', name: 'BONG CHEN', position: 'Guru Penolong', category: 'TEACHER', email: 'bong@school.edu', gender: 'L', phone: '012-0000001', employmentStatus: 'AKTIF', teachingStatus: 'MENGAJAR' },
  { id: 't2', name: 'LAU HIONG ING', position: 'Guru Penolong', category: 'TEACHER', email: 'lau@school.edu', gender: 'P', phone: '012-0000002', employmentStatus: 'AKTIF', teachingStatus: 'MENGAJAR' },
  { id: 't3', name: 'CHUA SIEW HONG', position: 'Guru Penolong', category: 'TEACHER', email: 'chua@school.edu', gender: 'P', phone: '012-0000003', employmentStatus: 'AKTIF', teachingStatus: 'MENGAJAR' },
  { id: 't4', name: 'WONG SIEW LING', position: 'Guru Penolong', category: 'TEACHER', email: 'wong@school.edu', gender: 'P', phone: '012-0000004', employmentStatus: 'AKTIF', teachingStatus: 'MENGAJAR' },
];

// 1. Year-scoped committee doc ID & legacy 2026 vs 2027 isolation
assert.equal(getKokoCommitteeDocId(schoolCode, 'tkrs', '2026'), 'tkrs_2026');
assert.equal(getKokoCommitteeDocId(schoolCode, 'tkrs', '2027'), 'tkrs_2027');
assert.equal(getKokoCommitteeDocId('YCC9999', 'tkrs', '2027'), 'YCC9999__tkrs_2027');

const legacyCommittees = {
  tkrs: {
    ketuaGuruPenasihat: 'BONG CHEN',
    guruPenasihat: ['LAU HIONG ING'],
  },
  tkrs_2027: {
    academicYear: '2027',
    ketuaGuruPenasihat: 'CHUA SIEW HONG',
    guruPenasihat: ['WONG SIEW LING'],
  },
};

const resolved2026 = resolveKokoCommitteeRecord(legacyCommittees, schoolCode, 'tkrs', 'TKRS', '2026');
assert.equal(resolved2026?.ketuaGuruPenasihat, 'BONG CHEN');

const resolved2027 = resolveKokoCommitteeRecord(legacyCommittees, schoolCode, 'tkrs', 'TKRS', '2027');
assert.equal(resolved2027?.ketuaGuruPenasihat, 'CHUA SIEW HONG');

const resolved2028 = resolveKokoCommitteeRecord(legacyCommittees, schoolCode, 'tkrs', 'TKRS', '2028');
assert.equal(resolved2028, null, 'Year 2028 should NOT inherit legacy 2026 unscoped records');

// 2. Sync Kokurikulum committees -> MySG items (preserving manual AJK & canonical jawatanRasmi)
const baseItems = mergeMySGCatalogWithSaved(MYSG_DEFAULT_CATALOG);
const ubSlot1 = baseItems.find(
  (i) => i.pillar === 'KOKURIKULUM' && i.jawatanRasmi === 'Penyelaras Unit Badan Beruniform 1'
);
assert.ok(ubSlot1, 'UB slot 1 should exist in default catalog');
// Add a manual Master Data AJK on UB JK Induk
ubSlot1.ahliList = [{ teacherId: 't4', teacherName: 'WONG SIEW LING' }];

const groups = [
  { id: 'tkrs', name: 'TKRS', category: 'uniform' as const },
  { id: 'pajs', name: 'Kelab PAJS', category: 'club' as const },
  { id: 'bola_tampar', name: 'Bola Tampar', category: 'sport' as const },
];

const committees2027 = {
  tkrs_2027: {
    academicYear: '2027',
    ketuaGuruPenasihat: 'BONG CHEN',
    guruPenasihat: ['LAU HIONG ING'],
  },
  pajs_2027: {
    academicYear: '2027',
    ketuaGuruPenasihat: 'CHUA SIEW HONG',
    guruPenasihat: ['BONG CHEN'],
  },
  bola_tampar_2027: {
    academicYear: '2027',
    ketuaGuruPenasihat: 'WONG SIEW LING',
    guruPenasihat: [],
  },
};

const sync1 = applyKokoCommitteesToMySGItems({
  mysgItems: baseItems,
  groups,
  committeesByKey: committees2027,
  schoolCode,
  academicYear: '2027',
  teachers,
});

assert.equal(sync1.updatedJrSlots, 3);

// Canonical jawatanRasmi must stay intact across mergeMySGCatalogWithSaved, with kokoUnitName preserved
const remerged = mergeMySGCatalogWithSaved(sync1.items);
const syncedTkrs = remerged.find(
  (i) => i.pillar === 'KOKURIKULUM' && i.jawatanRasmi === 'Penyelaras Unit Badan Beruniform 1'
);
assert.ok(syncedTkrs);
assert.equal(syncedTkrs.assignedTeacherName, 'BONG CHEN');
assert.equal(extractKokoUnitNameFromItem(syncedTkrs), 'TKRS');
assert.equal(syncedTkrs.catatan, 'Unit: TKRS');
assert.ok(
  syncedTkrs.ahliList?.some((a) => a.teacherName === 'LAU HIONG ING'),
  'Co-advisor should be synced into JK AJK list'
);
assert.ok(
  syncedTkrs.ahliList?.some((a) => a.teacherName === 'WONG SIEW LING'),
  'Manual Master Data AJK should be preserved'
);

// 3. Teacher workload radar & Surat Lantikan summary computation
const radar = computeTeacherWorkloadRadar(remerged, teachers);
const bongRadar = radar.find((r) => r.teacherName === 'BONG CHEN');
assert.ok(bongRadar);
assert.equal(bongRadar.positionCount, 1, 'Bong Chen holds 1 JR (TKRS)');
assert.equal(bongRadar.ahliCount, 1, 'Bong Chen holds 1 AJK (Kelab PAJS)');
assert.equal(bongRadar.totalMata, bongRadar.jrMata + 1);

// 4. Removing co-advisor in Kokurikulum removes ONLY Kokurikulum-synced AJK, preserving manual AJK
const committees2027RemovedCo = {
  ...committees2027,
  tkrs_2027: {
    academicYear: '2027',
    ketuaGuruPenasihat: 'BONG CHEN',
    guruPenasihat: [],
  },
};
const sync2 = applyKokoCommitteesToMySGItems({
  mysgItems: remerged,
  groups,
  committeesByKey: committees2027RemovedCo,
  schoolCode,
  academicYear: '2027',
  teachers,
});
const tkrsAfterRemoval = sync2.items.find(
  (i) => i.pillar === 'KOKURIKULUM' && i.jawatanRasmi === 'Penyelaras Unit Badan Beruniform 1'
);
assert.ok(tkrsAfterRemoval);
assert.equal(
  tkrsAfterRemoval.ahliList?.some((a) => a.teacherName === 'LAU HIONG ING'),
  false,
  'Removed co-advisor should be removed from JK AJK list'
);
assert.equal(
  tkrsAfterRemoval.ahliList?.some((a) => a.teacherName === 'WONG SIEW LING'),
  true,
  'Manual Master Data AJK must still be preserved after Kokurikulum removal'
);

// 5. Carta Organisasi reflects synced Kokurikulum unit name
const carta = buildCartaOrganisasiData({
  personnel: teachers,
  mysgItems: remerged,
  schoolName: 'SJK (C) CHUNG HUA BALINGIAN',
  schoolCode,
  academicYear: '2027',
});
const tkrsNode = carta.kokurikulum.badanBeruniform.find((n) => n.holderName === 'BONG CHEN');
assert.ok(tkrsNode, 'Carta Organisasi should include Bong Chen under Badan Beruniform');
assert.ok(
  tkrsNode.title.includes('TKRS') && tkrsNode.shortTitle.includes('TKRS'),
  `Carta node should include TKRS unit name, got title="${tkrsNode.title}" shortTitle="${tkrsNode.shortTitle}"`
);

// 6. Per-unit Guru Penasihat Bersama in Carta Organisasi (2 uniform units + manual AJK preservation)
const multiUniformGroups = [
  { id: 'bsmm', name: 'Bulan Sabit Merah Malaysia', category: 'uniform' as const },
  { id: 'krs', name: 'Kadet Remaja Sekolah', category: 'uniform' as const },
];
const multiUniformCommittees = {
  bsmm_2026: {
    academicYear: '2026',
    groupId: 'bsmm',
    groupName: 'Bulan Sabit Merah Malaysia',
    category: 'uniform' as const,
    ketuaGuruPenasihat: 'BONG CHEN',
    guruPenasihat: ['LAU HIONG ING'],
  },
  krs_2026: {
    academicYear: '2026',
    groupId: 'krs',
    groupName: 'Kadet Remaja Sekolah',
    category: 'uniform' as const,
    ketuaGuruPenasihat: 'CHUA SIEW HONG',
    guruPenasihat: ['WONG SIEW LING'],
  },
  bsmm_2027: {
    academicYear: '2027',
    groupId: 'bsmm',
    groupName: 'Bulan Sabit Merah Malaysia',
    category: 'uniform' as const,
    ketuaGuruPenasihat: 'WONG SIEW LING',
    guruPenasihat: ['CHUA SIEW HONG'],
  },
};

const baseForMulti = mergeMySGCatalogWithSaved(MYSG_DEFAULT_CATALOG);
const ub1Multi = baseForMulti.find(
  (i) => i.pillar === 'KOKURIKULUM' && i.jawatanRasmi === 'Penyelaras Unit Badan Beruniform 1'
)!;
// Add a manual non-koko AJK on UB JK Induk (e.g. a 5th teacher)
ub1Multi.ahliList = [{ teacherId: 't5', teacherName: 'KELLY LAU SIAO ROU' }];

const syncedMulti2026 = applyKokoCommitteesToMySGItems({
  mysgItems: baseForMulti,
  groups: multiUniformGroups,
  committeesByKey: multiUniformCommittees,
  schoolCode,
  academicYear: '2026',
  teachers,
});

const cartaMulti2026 = buildCartaOrganisasiData({
  personnel: teachers,
  mysgItems: syncedMulti2026.items,
  kokoCommittees: multiUniformCommittees,
  kokoGroups: multiUniformGroups,
  schoolName: 'SJK (C) CHUNG HUA BALINGIAN',
  schoolCode,
  academicYear: '2026',
});

const bsmmNode2026 = cartaMulti2026.kokurikulum.badanBeruniform.find(
  (n) => n.shortTitle.includes('Bulan Sabit Merah Malaysia')
);
const krsNode2026 = cartaMulti2026.kokurikulum.badanBeruniform.find(
  (n) => n.shortTitle.includes('Kadet Remaja Sekolah')
);

assert.ok(bsmmNode2026, 'BSMM node should exist in Carta Organisasi');
assert.ok(krsNode2026, 'KRS node should exist in Carta Organisasi');
assert.deepEqual(
  bsmmNode2026.coAdvisors,
  ['LAU HIONG ING'],
  'BSMM should display ONLY its own Guru Penasihat Bersama'
);
assert.deepEqual(
  krsNode2026.coAdvisors,
  ['WONG SIEW LING'],
  'KRS should display ONLY its own Guru Penasihat Bersama'
);
assert.deepEqual(
  bsmmNode2026.ahliNames,
  ['KELLY LAU SIAO ROU'],
  'Slot 1 should NOT dump KRS co-advisor into BSMM AJK, while keeping manual JK Induk AJK'
);

// Year 2027 should only pick 2027 co-advisors (and NOT inherit 2026 KRS)
const cartaMulti2027 = buildCartaOrganisasiData({
  personnel: teachers,
  mysgItems: mergeMySGCatalogWithSaved(MYSG_DEFAULT_CATALOG),
  kokoCommittees: multiUniformCommittees,
  kokoGroups: multiUniformGroups,
  schoolName: 'SJK (C) CHUNG HUA BALINGIAN',
  schoolCode,
  academicYear: '2027',
});
const bsmmNode2027 = cartaMulti2027.kokurikulum.badanBeruniform.find(
  (n) => n.shortTitle.includes('Bulan Sabit Merah Malaysia')
);
assert.ok(bsmmNode2027, 'Unsynced 2027 BSMM unit in koko_committees should still render in Carta');
assert.equal(bsmmNode2027.holderName, 'WONG SIEW LING');
assert.deepEqual(bsmmNode2027.coAdvisors, ['CHUA SIEW HONG']);
assert.equal(
  cartaMulti2027.kokurikulum.badanBeruniform.some((n) => n.shortTitle.includes('Kadet Remaja Sekolah')),
  false,
  '2026 KRS should NOT leak into 2027 Carta'
);

// 7. Cross-year Clone Plan ("Salin dari Sesi 2026"): all 3 categories (Unit Beruniform, Kelab, Sukan) + Guru Penasihat
const mixedYearGroups = [
  { id: 'bsmm', name: 'Bulan Sabit Merah Malaysia', category: 'uniform' as const }, // legacy shared (no academicYear)
  { id: 'krs_2026', name: 'Kadet Remaja Sekolah', category: 'uniform' as const, academicYear: '2026' }, // 2026-explicit
  { id: 'pals', name: 'PALS', category: 'club' as const },
  { id: 'steam_2026', name: 'STEAM', category: 'club' as const, academicYear: '2026' },
  { id: 'olahraga', name: 'Olahraga', category: 'sport' as const },
  { id: 'catur_2026', name: 'Catur', category: 'sport' as const, academicYear: '2026' },
  { id: 'robotik_2028', name: 'Robotik Masa Depan', category: 'club' as const, academicYear: '2028' }, // future year should stay isolated
];

const groupsIn2026 = filterKokoGroupsForYear(mixedYearGroups, '2026');
assert.equal(groupsIn2026.length, 6, '2026 should include shared + 2026 groups, excluding 2028');
const groupsIn2027BeforeClone = filterKokoGroupsForYear(mixedYearGroups, '2027');
assert.equal(groupsIn2027BeforeClone.length, 3, '2027 before clone sees only legacy shared groups');

const sourceCommittees2026 = {
  bsmm: {
    ketuaGuruPenasihat: 'BONG CHEN',
    guruPenasihat: ['LAU HIONG ING'],
  },
  krs_2026_2026: {
    academicYear: '2026',
    groupId: 'krs_2026',
    groupName: 'Kadet Remaja Sekolah',
    category: 'uniform' as const,
    ketuaGuruPenasihat: 'CHUA SIEW HONG',
    guruPenasihat: ['WONG SIEW LING'],
  },
  pals: {
    ketuaGuruPenasihat: 'LAU HIONG ING',
    guruPenasihat: ['BONG CHEN'],
  },
  olahraga_2026: {
    academicYear: '2026',
    groupId: 'olahraga',
    groupName: 'Olahraga',
    category: 'sport' as const,
    ketuaGuruPenasihat: 'WONG SIEW LING',
    guruPenasihat: ['CHUA SIEW HONG'],
  },
};

const clonePlan2027 = buildKokoYearClonePlan({
  groups: mixedYearGroups,
  committeesByKey: sourceCommittees2026,
  schoolCode,
  sourceYear: '2026',
  targetYear: '2027',
  mode: 'overwrite',
});

assert.equal(clonePlan2027.totalUnits, 6, 'Should include all 6 units across uniform, club, sport');
assert.equal(clonePlan2027.countsByCategory.uniform.totalUnits, 2);
assert.equal(clonePlan2027.countsByCategory.club.totalUnits, 2);
assert.equal(clonePlan2027.countsByCategory.sport.totalUnits, 2);
assert.equal(clonePlan2027.totalNewGroups, 3, 'Only the 3 year-2026-explicit units need new 2027 koko_groups docs');

const bsmmPlan = clonePlan2027.units.find((u) => u.unitName === 'Bulan Sabit Merah Malaysia')!;
assert.equal(bsmmPlan.needsCreateGroup, false);
assert.equal(bsmmPlan.mergedKetua, 'BONG CHEN');
assert.deepEqual(bsmmPlan.mergedCoAdvisors, ['LAU HIONG ING']);

const krsPlan = clonePlan2027.units.find((u) => u.unitName === 'Kadet Remaja Sekolah')!;
assert.equal(krsPlan.needsCreateGroup, true);
assert.equal(krsPlan.mergedKetua, 'CHUA SIEW HONG');
assert.deepEqual(krsPlan.mergedCoAdvisors, ['WONG SIEW LING']);

const olahragaPlan = clonePlan2027.units.find((u) => u.unitName === 'Olahraga')!;
assert.equal(olahragaPlan.mergedKetua, 'WONG SIEW LING');
assert.deepEqual(olahragaPlan.mergedCoAdvisors, ['CHUA SIEW HONG']);

// Check fill-empty mode preserves existing 2027 appointment while filling empty units
const clonePlanFillEmpty = buildKokoYearClonePlan({
  groups: mixedYearGroups,
  committeesByKey: {
    ...sourceCommittees2026,
    bsmm_2027: {
      academicYear: '2027',
      groupId: 'bsmm',
      groupName: 'Bulan Sabit Merah Malaysia',
      category: 'uniform' as const,
      ketuaGuruPenasihat: 'WONG SIEW LING',
      guruPenasihat: ['CHUA SIEW HONG'],
    },
  },
  schoolCode,
  sourceYear: '2026',
  targetYear: '2027',
  mode: 'fill-empty',
});

const bsmmFillPlan = clonePlanFillEmpty.units.find((u) => u.unitName === 'Bulan Sabit Merah Malaysia')!;
assert.equal(bsmmFillPlan.mergedKetua, 'WONG SIEW LING', 'fill-empty preserves existing 2027 Ketua');
assert.equal(bsmmFillPlan.willUpdateCommittee, false);

const palsFillPlan = clonePlanFillEmpty.units.find((u) => u.unitName === 'PALS')!;
assert.equal(palsFillPlan.mergedKetua, 'LAU HIONG ING', 'fill-empty copies 2026 Ketua into empty 2027 unit');
assert.equal(palsFillPlan.willUpdateCommittee, true);

console.log('ALL KOKURIKULUM-MYSG SYNC TESTS PASSED');
