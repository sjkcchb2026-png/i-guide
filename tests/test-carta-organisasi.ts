import assert from 'node:assert/strict';
import { buildCartaOrganisasiData } from '../src/utils/cartaOrganisasiHelper';
import { MYSG_DEFAULT_CATALOG, MySGJawatankuasaItem } from '../src/utils/mysgJawatankuasaCatalog';
import { PersonnelProfile } from '../src/types';

const samplePersonnel: PersonnelProfile[] = [
  {
    id: 'p1',
    name: 'TEO YANG MING',
    gender: 'L',
    email: 'gb@moe.edu.my',
    phone: '010',
    position: 'GB',
    category: 'PRINCIPAL',
    employmentStatus: 'Tetap',
    teachingStatus: 'Aktif',
  },
  {
    id: 'p2',
    name: 'HO HUI HUA',
    gender: 'P',
    email: 'pkp@moe.edu.my',
    phone: '013',
    position: 'PK 1',
    category: 'GURU',
    employmentStatus: 'Tetap',
    teachingStatus: 'Aktif',
  },
  {
    id: 'p3',
    name: 'TIONG KO ING',
    gender: 'P',
    email: 'pkhem@moe.edu.my',
    phone: '013',
    position: 'PK HEM',
    category: 'GURU',
    employmentStatus: 'Tetap',
    teachingStatus: 'Aktif',
  },
  {
    id: 'p4',
    name: 'JENNY WONG',
    gender: 'P',
    email: 'pkkk@moe.edu.my',
    phone: '011',
    position: 'PK KK',
    category: 'GURU',
    employmentStatus: 'Tetap',
    teachingStatus: 'Aktif',
  },
  {
    id: 'p5',
    name: 'SITI AMINAH',
    gender: 'P',
    email: 'pt@moe.edu.my',
    phone: '012',
    position: 'Pembantu Tadbir (PT)',
    category: 'AKP',
    employmentStatus: 'Tetap',
    teachingStatus: 'Aktif',
  },
];

// Clone catalog and fill ONLY selected roles + leave others blank or "Tiada / Kosong"
const sampleMysg: MySGJawatankuasaItem[] = MYSG_DEFAULT_CATALOG.map((item) => {
  if (item.id === 'PENTADBIRAN_1_Setiausaha Pengurusan & Minit Mesyuarat Guru') {
    return { ...item, assignedTeacherName: 'NGU CHUI YING' };
  }
  if (item.id === 'KURIKULUM_17_Ketua Panitia Bahasa Cina (BC)') {
    return { ...item, assignedTeacherName: 'LIEW SHIAO CHING' };
  }
  if (item.id === 'KURIKULUM_18_Ketua Panitia Bahasa Melayu (BM)') {
    return { ...item, assignedTeacherName: 'Tiada / Kosong' }; // must be treated as empty!
  }
  if (item.id === 'HEM_14_Guru Kelas Tahun 1') {
    return { ...item, assignedTeacherName: 'STEPHANIE WONG ENG HEE' };
  }
  if (item.id === 'KOKURIKULUM_1_Setiausaha Kokurikulum') {
    return { ...item, assignedTeacherName: 'LAI CHIN ING' };
  }
  if (item.id === 'KOKURIKULUM_6_Penyelaras Koakademik Bahasa Cina (BC)') {
    return { ...item, assignedTeacherName: 'LIEW SHIAO CHING' };
  }
  return { ...item, assignedTeacherName: '' };
});

const model = buildCartaOrganisasiData({
  personnel: samplePersonnel,
  mysgItems: sampleMysg,
  classes: [],
  timetableClassTeachers: {},
  schoolName: 'SJK (C) CHUNG HUA BALINGIAN',
  schoolCode: 'YCC3404',
  academicYear: '2026',
});

// 1. LPS & PIBKS label check (no PIBG)
assert.equal(model.externalBodyLabel, 'LEMBAGA PENGELOLA SEKOLAH (LPS) & PIBKS');
assert.equal(model.externalBodyLabel.includes('PIBG'), false);

// 2. Top 4 leaders resolved
assert.equal(model.leadership.gb.name, 'TEO YANG MING');
assert.equal(model.leadership.pkp.name, 'HO HUI HUA');
assert.equal(model.leadership.pkhem.name, 'TIONG KO ING');
assert.equal(model.leadership.pkkk.name, 'JENNY WONG');

// 3. Sparse filtering: only filled roles appear, "Tiada / Kosong" filtered out
assert.equal(model.pentadbiran.suPengurusan.length, 1);
assert.equal(model.pentadbiran.suPengurusan[0].holderName, 'NGU CHUI YING');
assert.equal(model.pentadbiran.suSkpm.length, 0);
assert.equal(model.kurikulum.ketuaPanitia.length, 1);
assert.equal(model.kurikulum.ketuaPanitia[0].subjectCode, 'BC');
assert.equal(model.hem.guruKelas.length, 1);
assert.equal(model.hem.guruKelas[0].yearLevel, 1);
assert.equal(model.hem.guruKelas[0].teacherName, 'STEPHANIE WONG ENG HEE');
assert.equal(model.kokurikulum.suKokurikulum.length, 1);
assert.equal(model.kokurikulum.koakademik.length, 1);
assert.equal(model.akpStaff.length, 1);
assert.equal(model.akpStaff[0].roleCode, 'PT');

// 4. Empty personnel skeleton test (top 4 leaders still persist cleanly)
const emptyModel = buildCartaOrganisasiData({
  personnel: [],
  mysgItems: [],
  classes: [],
  timetableClassTeachers: {},
  schoolName: 'SEKOLAH UJIAN',
  schoolCode: 'YCC9999',
  academicYear: '2027',
});
assert.equal(emptyModel.leadership.gb.roleTitle, 'GURU BESAR');
assert.equal(emptyModel.leadership.pkp.roleTitle, 'PK PENTADBIRAN (PKP)');
assert.equal(emptyModel.leadership.pkhem.roleTitle, 'PK HAL EHWAL MURID (PK HEM)');
assert.equal(emptyModel.leadership.pkkk.roleTitle, 'PK KOKURIKULUM (PK KK)');
assert.equal(emptyModel.stats.totalAssignedRoles, 0);

console.log('✅ All Carta Organisasi sparse rendering & data mapping tests passed!');
