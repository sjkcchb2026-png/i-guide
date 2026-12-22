import * as XLSX from 'xlsx';
import { PersonnelProfile } from '../types';

export type MySGPillar = 'PENTADBIRAN' | 'KURIKULUM' | 'HEM' | 'KOKURIKULUM';
export type MySGTahapBeban = 'BERAT' | 'SEDERHANA' | 'RINGAN';
export type MySGSkpmBucket = 'Std 1 & 2' | 'Std 3.1' | 'Std 3.2' | 'Std 3.3' | 'Std 4' | 'Std 5';

export interface MySGAhliItem {
  teacherId: string;
  teacherName: string;
}

export interface MySGJawatankuasaItem {
  id?: string;
  kodMySG: string;
  pillar: MySGPillar;
  jawatankuasaInduk: string;
  jawatanRasmi: string;
  tahapBeban: MySGTahapBeban;
  mataBeban: number;
  skpmBucket: MySGSkpmBucket;
  skpmStandardRef: string;
  deskripsiTugas?: string;
  catatan?: string;
  assignedTeacherId?: string;
  assignedTeacherName?: string;
  ahliList?: MySGAhliItem[];
  customDueDate?: string;
  isOptionalSlot?: boolean;
  kokoUnitName?: string;
  kokoGroupId?: string;
  kokoCategory?: 'uniform' | 'club' | 'sport';
  kokoSyncedAhliKeys?: string[];
  kokoPenasihatBersama?: MySGAhliItem[];
}

export function getMySGItemId(
  item: Pick<MySGJawatankuasaItem, 'id' | 'pillar' | 'jawatanRasmi' | 'kodMySG'>,
  fallbackIndex: number = 0
): string {
  if (item.id && item.id.trim()) {
    return item.id.trim();
  }
  const komponenKey = item.pillar || 'PENTADBIRAN';
  const rowNumber = fallbackIndex + 1;
  const jawatan = (item.jawatanRasmi || item.kodMySG || 'Jawatan')
    .replace(/\s+/g, ' ')
    .trim();
  return `${komponenKey}_${rowNumber}_${jawatan}`;
}

export interface MySGKoakademikOption {
  code: string;
  unit: string;
  subjectLabel: string;
}

export const MYSG_OPR_KOAKADEMIK_OPTIONS: MySGKoakademikOption[] = [
  {
    code: 'PM25-3.2.5.1-KOAKADEMIK-BC',
    unit: 'Koakademik Bahasa Cina (BC)',
    subjectLabel: 'Panitia Bahasa Cina',
  },
  {
    code: 'PM25-3.2.5.1-KOAKADEMIK-BM',
    unit: 'Koakademik Bahasa Melayu (BM)',
    subjectLabel: 'Panitia Bahasa Melayu',
  },
  {
    code: 'PM25-3.2.5.1-KOAKADEMIK-BI',
    unit: 'Koakademik Bahasa Inggeris (BI)',
    subjectLabel: 'Panitia Bahasa Inggeris',
  },
  {
    code: 'PM25-3.2.5.1-KOAKADEMIK-STEM',
    unit: 'Koakademik STEM (Sains, Matematik & RBT)',
    subjectLabel: 'Panitia Sains / Matematik / RBT',
  },
  {
    code: 'PM25-3.2.5.1-KOAKADEMIK-SENI',
    unit: 'Koakademik Kesenian & Kebudayaan (PSV & Muzik)',
    subjectLabel: 'Panitia PSV / Muzik',
  },
  {
    code: 'PM25-3.2.5.1-KOAKADEMIK-AGAMA',
    unit: 'Koakademik Pendidikan Islam (MTQ / Adab) & Moral',
    subjectLabel: 'Panitia PAI / Pendidikan Moral',
  },
];

export const MYSG_DEFAULT_CATALOG: MySGJawatankuasaItem[] = [
  // ======================== 1. PENTADBIRAN (28 ITEMS — STD 1 & 2) ========================
  {
    id: 'PENTADBIRAN_1_Setiausaha Pengurusan & Minit Mesyuarat Guru',
    kodMySG: 'JR01 [SU PENGURUSAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan & Pentadbiran Sekolah',
    jawatanRasmi: 'Setiausaha Pengurusan & Minit Mesyuarat Guru',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1 & 2.1 — Kepimpinan & Pengurusan Organisasi',
    deskripsiTugas: 'Mengurus panggilan mesyuarat guru, mencatat minit mengikut PKPA Bil. 2/1991 serta menyelaras maklum balas.',
  },
  {
    id: 'PENTADBIRAN_2_Penyelaras Perancangan Strategik & Takwim Sekolah',
    kodMySG: 'JR01 [SU PENGURUSAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan & Pentadbiran Sekolah',
    jawatanRasmi: 'Penyelaras Perancangan Strategik & Takwim Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.1 — Hala Tuju & Perancangan Strategik Sekolah',
    deskripsiTugas: 'Menyelaras penyediaan Pelan Strategik Sekolah (PSO) dan Buku Pengurusan & Takwim Tahunan.',
  },
  {
    id: 'PENTADBIRAN_3_Setiausaha / Penyelaras SKPM Kualiti@Sekolah',
    kodMySG: 'JR02 [PENYELARAS SKPM]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK SKPM Kualiti@Sekolah (SKAS)',
    jawatanRasmi: 'Setiausaha / Penyelaras SKPM Kualiti@Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.2 & 2.1 — Pengurusan Kualiti Sekolah',
    deskripsiTugas: 'Menyelaras Pasukan Pelaksana Standard (PPS), pengumpulan evidens OPR SKPM dan semakan skor tahunan.',
  },
  {
    id: 'PENTADBIRAN_4_Guru Data & Maklumat Sekolah (EMIS / MOEIS / idMe)',
    kodMySG: 'JR03 [GURU DATA & MAKLUMAT]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Maklumat Sekolah (JPMS)',
    jawatanRasmi: 'Guru Data & Maklumat Sekolah (EMIS / MOEIS / idMe)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.1 — Pengurusan Sumber Manusia & Data',
    deskripsiTugas: 'Mengemas kini data EMIS, e-Operasi, MOEIS dan idMe serta menyediakan laporan statistik rasmi sekolah.',
  },
  {
    id: 'PENTADBIRAN_ASET_1_Pegawai Aset',
    kodMySG: 'JR04 [PEGAWAI ASET]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: 'Pegawai Aset',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pengurusan Aset Alih & Tak Alih (JKPAK)',
    deskripsiTugas: 'Menyelaras pengurusan aset alih dan stor kerajaan sekolah, mesyuarat JKPAK serta penyediaan laporan sukuan dan tahunan KEW.PA.',
  },
  {
    id: 'PENTADBIRAN_ASET_2_Pembantu Pegawai Aset',
    kodMySG: 'JR04 [PEMBANTU PEGAWAI ASET]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: 'Pembantu Pegawai Aset',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Sokongan Pengurusan Aset Alih',
    deskripsiTugas: 'Membantu Pegawai Aset mengemas kini rekod daftar aset, fail KEW.PA, pelabelan nombor siri pendaftaran dan dokumentasi JKPAK.',
  },
  {
    id: 'PENTADBIRAN_ASET_8_Pegawai Stor',
    kodMySG: 'JR04 [PEGAWAI STOR]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: 'Pegawai Stor',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pengurusan Stor Kerajaan Sekolah',
    deskripsiTugas: 'Mengurus penerimaan, penyimpanan, pengeluaran dan rekod daftar stok stor sekolah mengikut Tatacara Pengurusan Stor Kerajaan (TPS / KEW.PS).',
  },
  {
    id: 'PENTADBIRAN_ASET_4_Pegawai Pemverifikasi Stor',
    kodMySG: 'JR04 [PEMVERIFIKASI STOR]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: 'Pegawai Pemverifikasi Stor',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Verifikasi Stor Kerajaan',
    deskripsiTugas: 'Melaksanakan pengiraan dan verifikasi stok stor sekolah mengikut Tatacara Pengurusan Stor Kerajaan (TPS / KEW.PS).',
  },
  ...[1, 2].map((slot): MySGJawatankuasaItem => ({
    id: `PENTADBIRAN_ASET_3_${slot}_Lembaga Pemeriksa Pelupusan ${slot}`,
    kodMySG: 'JR04 [LEMBAGA PEMERIKSA PELUPUSAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: `Lembaga Pemeriksa Pelupusan ${slot}`,
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pemeriksaan & Pelupusan Aset Alih',
    deskripsiTugas: 'Memeriksa aset alih yang dicadangkan untuk dilupuskan, menilai keadaan fizikal dan mengemukakan syor pelupusan menerusi KEW.PA-21.',
  })),
  ...[1, 2].map((slot): MySGJawatankuasaItem => ({
    id: `PENTADBIRAN_ASET_5_${slot}_Pegawai Pendaftar ${slot}`,
    kodMySG: 'JR04 [PEGAWAI PENDAFTAR]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: `Pegawai Pendaftar ${slot}`,
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pendaftaran Harta Modal & Aset Bernilai Rendah',
    deskripsiTugas: 'Mendaftarkan aset alih yang diterima ke dalam daftar KEW.PA-3 / KEW.PA-4 serta memastikan pelabelan hak milik kerajaan lengkap.',
  })),
  ...[1, 2].map((slot): MySGJawatankuasaItem => ({
    id: `PENTADBIRAN_ASET_6_${slot}_Pegawai Penerima ${slot}`,
    kodMySG: 'JR04 [PEGAWAI PENERIMA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: `Pegawai Penerima ${slot}`,
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Penerimaan & Pengesahan Aset',
    deskripsiTugas: 'Menerima, menyemak kuantiti serta kualiti fizikal bekalan/aset daripada pembekal berdasarkan pesanan rasmi dan melengkapkan KEW.PA-1.',
  })),
  ...[1, 2].map((slot): MySGJawatankuasaItem => ({
    id: `PENTADBIRAN_ASET_7_${slot}_Pegawai Pemeriksa ${slot}`,
    kodMySG: 'JR04 [PEGAWAI PEMERIKSA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: `Pegawai Pemeriksa ${slot}`,
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pemeriksaan Tahunan Aset Alih',
    deskripsiTugas: 'Melaksanakan pemeriksaan fizikal tahunan ke atas Harta Modal dan Aset Alih Bernilai Rendah serta menyediakan laporan KEW.PA-11 & KEW.PA-12.',
  })),
  {
    id: 'PENTADBIRAN_7_Penyelaras Latihan Dalam Perkhidmatan (LDP / SPLKPM)',
    kodMySG: 'JR05 [PENYELARAS LDP / SPLKPM]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Latihan Dalam Perkhidmatan (LDP / SPLKPM)',
    jawatanRasmi: 'Penyelaras Latihan Dalam Perkhidmatan (LDP / SPLKPM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.2 — Pembangunan Sumber Manusia',
    deskripsiTugas: 'Menyelaras analisis keperluan latihan (TNA), kursus LDP dalaman dan pemantauan mata kredit SPLKPM.',
  },
  {
    id: 'PENTADBIRAN_8_Setiausaha Jawatankuasa Pengurusan Kewangan & Akaun (JPKA)',
    kodMySG: 'JR06 [SU KEWANGAN & JPKA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Kewangan & Akaun Sekolah (JPKA)',
    jawatanRasmi: 'Setiausaha Jawatankuasa Pengurusan Kewangan & Akaun (JPKA)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.3.1 — Pengurusan Kewangan',
    deskripsiTugas: 'Mengurus mesyuarat JPKA sukuan, pemantauan prestasi perbelanjaan PCG dan pematuhan tatacara kewangan.',
  },
  {
    id: 'PENTADBIRAN_9_Penyelaras Penyelenggaraan Fizikal & Prasarana Sekolah',
    kodMySG: 'JR07 [PENYELARAS PRASARANA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pembangunan Fizikal & Penyelenggaraan Prasarana',
    jawatanRasmi: 'Penyelaras Penyelenggaraan Fizikal & Prasarana Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.5.1 — Persekitaran Fizikal Sekolah',
    deskripsiTugas: 'Memantau keselamatan bangunan, penyelenggaraan kemudahan asas dan aduan kerosakan prasarana sekolah.',
  },
  {
    id: 'PENTADBIRAN_10_Penyelaras ICT, DELIMa & Infrastruktur Digital',
    kodMySG: 'JR08 [PENYELARAS ICT & DELIMA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan ICT, DELIMa & Pendigitalan Sekolah',
    jawatanRasmi: 'Penyelaras ICT, DELIMa & Infrastruktur Digital',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4.1 — Pengurusan Sumber Pendidikan & TMK',
    deskripsiTugas: 'Mengurus pelantar DELIMa KPM, peralatan ICT, rangkaian internet dan Dasar Pendidikan Digital.',
  },
  {
    id: 'PENTADBIRAN_11_Setiausaha PIBG & Penyelaras Sarana / PIBKS',
    kodMySG: 'JR09 [SU PIBG & PIBKS]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Permuafakatan Komuniti, PIBG & PIBKS',
    jawatanRasmi: 'Setiausaha PIBG & Penyelaras Sarana / PIBKS',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.7.1 — Permuafakatan Strategik',
    deskripsiTugas: 'Mengurus Mesyuarat Agung Tahunan PIBG, minit AJK PIBG dan pelaporan penglibatan ibu bapa/komuniti (PIBKS).',
  },
  {
    id: 'PENTADBIRAN_12_Bendahari PIBG Sekolah',
    kodMySG: 'JR09 [SU PIBG & PIBKS]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Permuafakatan Komuniti, PIBG & PIBKS',
    jawatanRasmi: 'Bendahari PIBG Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.7.1 — Pengurusan Dana & Akaun PIBG',
    deskripsiTugas: 'Mengurus penyata kewangan PIBG, rekod sumbangan dan pembentangan akaun dalam Mesyuarat Agung PIBG.',
  },
  {
    id: 'PENTADBIRAN_13_Penyelaras Hubungan Agensi Luar & Jaringan Komuniti',
    kodMySG: 'JR10 [PENYELARAS JARINGAN & JALINAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Permuafakatan Komuniti, PIBG & PIBKS',
    jawatanRasmi: 'Penyelaras Hubungan Agensi Luar & Jaringan Komuniti',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.7.1 — Jaringan & Jalinan Strategik',
    deskripsiTugas: 'Menyelaras kerjasama pintar dengan agensi kerajaan, NGO, alumni dan Lembaga Pengurus Sekolah (LPS).',
  },
  {
    id: 'PENTADBIRAN_14_Penyelaras Kajian Tindakan & Inovasi Guru',
    kodMySG: 'JR11 [PENYELARAS INOVASI]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Kajian Tindakan & Inovasi Sekolah',
    jawatanRasmi: 'Penyelaras Kajian Tindakan & Inovasi Guru',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.2 — Pembangunan Profesionalisme & Inovasi',
    deskripsiTugas: 'Membimbing pelaksanaan kajian tindakan PdPc serta dokumentasi projek inovasi sekolah.',
  },
  {
    id: 'PENTADBIRAN_15_Penyelaras Dokumentasi, OPR & Majalah / Buletin Sekolah',
    kodMySG: 'JR12 [PENYELARAS DOKUMENTASI & OPR]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Dokumentasi, OPR & Penerbitan Sekolah',
    jawatanRasmi: 'Penyelaras Dokumentasi, OPR & Majalah / Buletin Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.1 — Pengurusan Rekod & Dokumentasi Program',
    deskripsiTugas: 'Menyelaras pengumpulan One Page Report (OPR), arkib gambar rasmi dan penerbitan buletin tahunan.',
  },
  {
    id: 'PENTADBIRAN_16_Penyelaras Sistem Pengurusan Fail & Arkib Sekolah',
    kodMySG: 'JR13 [PENYELARAS FAIL & ARKIB]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Fail & Rekod Rasmi Sekolah',
    jawatanRasmi: 'Penyelaras Sistem Pengurusan Fail & Arkib Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.1 — Pengurusan Rekod Mengikut Klasifikasi Fail',
    deskripsiTugas: 'Memastikan sistem fail 100–800 diselenggara mengikut piawaian Arkib Negara dan tatacara surat-menyurat.',
  },
  {
    id: 'PENTADBIRAN_17_Penyelaras Pengurusan Bencana & Kecemasan Sekolah',
    kodMySG: 'JR14 [PENYELARAS BENCANA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Bencana & Risiko Sekolah',
    jawatanRasmi: 'Penyelaras Pengurusan Bencana & Kecemasan Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.5.1 & 2.6.1 — Kesediaan Menghadapi Bencana',
    deskripsiTugas: 'Menyediakan SOP banjir/kebakaran/jerebu serta pelaporan segera bencana ke PPD/JPN.',
  },
  {
    id: 'PENTADBIRAN_18_Penyelaras Iklim Sekolah, Perpaduan & RIMUP',
    kodMySG: 'JR15 [PENYELARAS PERPADUAN & RIMUP]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Iklim Sekolah, Perpaduan & RIMUP',
    jawatanRasmi: 'Penyelaras Iklim Sekolah, Perpaduan & RIMUP',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.6.1 — Pemahaman & Penerimaan Kepelbagaian',
    deskripsiTugas: 'Merancang program Rancangan Integrasi Murid Untuk Perpaduan (RIMUP) dan sambutan perayaan silang budaya.',
  },
  {
    id: 'PENTADBIRAN_19_Penyelaras Protokol, Majlis Rasmi & Perhimpunan Sekolah',
    kodMySG: 'JR16 [PENYELARAS MAJLIS & PROTOKOL]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Majlis Rasmi, Protokol & Perhimpunan Mingguan',
    jawatanRasmi: 'Penyelaras Protokol, Majlis Rasmi & Perhimpunan Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.6.1 — Pengurusan Majlis & Iklim Sekolah',
    deskripsiTugas: 'Menyelaras tatacara perhimpunan rasmi mingguan, jadual guru bertugas mingguan dan protokol acara sekolah.',
  },
  {
    id: 'PENTADBIRAN_20_Penyelaras Siaraya (PA System) & Peralatan Audio Visual',
    kodMySG: 'JR16 [PENYELARAS SIARAYA & PA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Majlis Rasmi, Protokol & Perhimpunan Mingguan',
    jawatanRasmi: 'Penyelaras Siaraya (PA System) & Peralatan Audio Visual',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4.1 — Pengurusan Peralatan Siaraya & Audio Visual',
    deskripsiTugas: 'Mengurus, memasang dan menyelenggara sistem audio / PA System serta peralatan audio visual bagi perhimpunan mingguan dan majlis rasmi sekolah.',
  },
  {
    id: 'PENTADBIRAN_23_Penyelaras Fotografi & Media Sosial Sekolah',
    kodMySG: 'JR12 [FOTOGRAFI & MEDIA SOSIAL]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Dokumentasi, OPR & Penerbitan Sekolah',
    jawatanRasmi: 'Penyelaras Fotografi & Media Sosial Sekolah',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4.1 & 2.7.1 — Fotografi Dokumentasi & Media Rasmi Sekolah',
    deskripsiTugas: 'Mengambil gambar dokumentasi aktiviti serta majlis sekolah dan mengemas kini hebahan media rasmi sekolah.',
  },
  {
    id: 'PENTADBIRAN_24_Penyelaras Perpustakaan',
    kodMySG: 'JR19 [PENYELARAS PERPUSTAKAAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Sekolah (Pengurusan Bilik Khas / PSS)',
    jawatanRasmi: 'Penyelaras Perpustakaan',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4.1 & 2.5.1 — Pengurusan Bilik Khas & Perpustakaan Sekolah',
    deskripsiTugas: 'Mengurus ketenteraman ruang perpustakaan, pengkatalogan & penyusunan rak buku, rekod pinjaman/pemulangan, jadual tugas pengawas perpustakaan serta keceriaan perpustakaan.',
  },
  {
    id: 'PENTADBIRAN_25_Setiausaha Dialog Prestasi',
    kodMySG: 'JR01 [DIALOG PRESTASI]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Sekolah',
    jawatanRasmi: 'Setiausaha Dialog Prestasi',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.2 & 2.1.1 — Pengurusan Dialog Prestasi Sekolah',
    deskripsiTugas: 'Menyelaras panggilan, agenda pembentangan data intervensi, minit dan tindakan susulan Dialog Prestasi peringkat sekolah.',
  },
  {
    id: 'PENTADBIRAN_26_Pembantu Prasekolah (PPM)',
    kodMySG: 'JR20 [PEMBANTU PRASEKOLAH]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Prasekolah',
    jawatanRasmi: 'Pembantu Prasekolah (PPM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.1 & 2.5.1 — Pengurusan Operasi & Kebajikan Prasekolah',
    deskripsiTugas: 'Membantu guru prasekolah dalam penyediaan bahan PdPc, pengurusan makan minum, kebersihan bilik darjah dan keselamatan murid prasekolah.',
  },
  {
    id: 'PENTADBIRAN_21_Pengerusi / Setiausaha Kelab Kebajikan Guru & Staf (KKGS)',
    kodMySG: 'JR17 [PENYELARAS KEBAJIKAN STAF]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Kebajikan Guru & Kakitangan (KKGS)',
    jawatanRasmi: 'Pengerusi / Setiausaha Kelab Kebajikan Guru & Staf (KKGS)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.6.1 — Iklim & Kesejahteraan Warga Sekolah',
    deskripsiTugas: 'Mengurus kebajikan warga guru/AKP, sambutan Hari Guru dan aktiviti ukhuwah kakitangan sekolah.',
  },
  {
    id: 'PENTADBIRAN_22_Penyelaras Program Transformasi Sekolah 2025 (TS25)',
    kodMySG: 'JR18 [PENYELARAS TS25]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Program Transformasi Sekolah (TS25)',
    jawatanRasmi: 'Penyelaras Program Transformasi Sekolah 2025 (TS25)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1 & 2.1 — Pengurusan Kemenjadian & Transformasi Sekolah',
    deskripsiTugas: 'Menyelaras pelaksanaan modul TS25, PInTaS, OPPM dan pembudayaan amalan terbaik sekolah.',
  },

  // ======================== 2. KURIKULUM (27 ITEMS — STD 3.1 & STD 4) ========================
  {
    id: 'KURIKULUM_1_Setiausaha Kurikulum Sekolah',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kurikulum Sekolah (JKS)',
    jawatanRasmi: 'Setiausaha Kurikulum Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.1.1 — Ketetapan Pelaksanaan Kurikulum',
    deskripsiTugas: 'Mengurus Mesyuarat Jawatankuasa Kurikulum Sekolah (JKS) min. 4 kali setahun, minit dan maklum balas.',
  },
  {
    id: 'KURIKULUM_2_Penyelaras Jadual Waktu & Guru Ganti (Relief)',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Jadual Waktu & Guru Ganti (MMI)',
    jawatanRasmi: 'Penyelaras Jadual Waktu & Guru Ganti (Relief)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.3.1 — Pengurusan Masa Instruksional (MMI)',
    deskripsiTugas: 'Menyusun Jadual Waktu Induk/Kelas/Persendirian mengikut SPI dan mengurus jadual guru ganti harian.',
  },
  {
    id: 'KURIKULUM_3_Setiausaha Peperiksaan Dalaman & Penyelaras UASA',
    kodMySG: 'JK02 [PENTAKSIRAN & PBD]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pentaksiran Berasaskan Sekolah (PBS / PBD / UASA)',
    jawatanRasmi: 'Setiausaha Peperiksaan Dalaman & Penyelaras UASA',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.4.1 — Pengurusan Penilaian Murid (UASA)',
    deskripsiTugas: 'Menyelaras takwim Ujian Akhir Sesi Akademik (UASA), muat turun instrumen, moderasi skrip dan analisis.',
  },
  {
    id: 'KURIKULUM_4_Penyelaras Pentaksiran Bilik Darjah (PBD) & Penjaminan Kualiti 4P',
    kodMySG: 'JK02 [PENTAKSIRAN & PBD]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pentaksiran Berasaskan Sekolah (PBS / PBD / UASA)',
    jawatanRasmi: 'Penyelaras Pentaksiran Bilik Darjah (PBD) & Penjaminan Kualiti 4P',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.4.1 — Pengurusan PBD & Penjaminan Kualiti 4P',
    deskripsiTugas: 'Menyelaras pengisian Tahap Penguasaan (TP) PBD dalam SPPB/idMe serta pemantauan Pementoran, Penyelarasan, Pemantauan & Pengesanan (4P).',
  },
  {
    id: 'KURIKULUM_5_Penyelaras Program Intervensi Tahun 1 (PitS)',
    kodMySG: 'JK03 [PEMULIHAN & INTERVENSI]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pemulihan Khas & Intervensi Literasi/Numerasi',
    jawatanRasmi: 'Penyelaras Program Intervensi Tahun 1 (PitS)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.3 — Program Intervensi Tahun 1 (PitS)',
    deskripsiTugas: 'Menyelaras saringan pengesanan awal literasi dan numerasi murid Tahun 1 serta pelaksanaan intervensi berfokus PitS.',
  },
  {
    id: 'KURIKULUM_6_Penyelaras Program Literasi dan Numerasi Sekolah Rendah (PLaN)',
    kodMySG: 'JK03 [PEMULIHAN & INTERVENSI]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pemulihan Khas & Intervensi Literasi/Numerasi',
    jawatanRasmi: 'Penyelaras Program Literasi dan Numerasi Sekolah Rendah (PLaN)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.3 — Program Peningkatan Pencapaian Murid (PLaN)',
    deskripsiTugas: 'Menyelaras pelaksanaan PLaN bagi murid Tahap 1 (Tahun 2 & Tahun 3) untuk mencapai penguasaan minimum sekurang-kurangnya TP3.',
  },
  {
    id: 'KURIKULUM_7_Penyelaras Pentaksiran Kompetensi dan Literasi (PKL)',
    kodMySG: 'JK02 [PENTAKSIRAN & PBD]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pentaksiran Berasaskan Sekolah (PBS / PBD / UASA)',
    jawatanRasmi: 'Penyelaras Pentaksiran Kompetensi dan Literasi (PKL)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.4.1 — Pentaksiran Kompetensi dan Literasi (PKL)',
    deskripsiTugas: 'Menyelaras pentadbiran PKL (Bacaan, Matematik, Sains & Kewangan) sejajar kerangka TIMSS/PISA peringkat sekolah.',
  },
  {
    id: 'KURIKULUM_8_Penyelaras Pendidikan Sivik',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kurikulum Sekolah (JKS)',
    jawatanRasmi: 'Penyelaras Pendidikan Sivik',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.1.1 & 3.1.2.1 — Pelaksanaan Pendidikan Sivik',
    deskripsiTugas: 'Menyelaras pelaksanaan Pendidikan Sivik (Kasih Sayang, Hormat-Menghormati, Bertanggungjawab, Kegembiraan) dalam PdPc dan perhimpunan.',
  },
  {
    id: 'KURIKULUM_9_Guru Pemulihan Khas',
    kodMySG: 'JK03 [PEMULIHAN & INTERVENSI]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pemulihan Khas & Intervensi Literasi/Numerasi',
    jawatanRasmi: 'Guru Pemulihan Khas',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.3 — Pengurusan Program Pemulihan Khas',
    deskripsiTugas: 'Mengurus ujian diagnostik, pengajaran pemulihan khas Bahasa Melayu & Matematik serta pelaporan data pemulihan.',
  },
  {
    id: 'KURIKULUM_11_Penyelaras Program NILAM Sekolah',
    kodMySG: 'JK04 [PUSAT SUMBER & NILAM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pusat Sumber Sekolah & NILAM',
    jawatanRasmi: 'Penyelaras Program NILAM Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 2.4.1 & 3.1.2.2 — Pembudayaan Galakan Membaca AINS / NILAM',
    deskripsiTugas: 'Memfokuskan statistik serta pelaporan bacaan AINS / NILAM murid seluruh sekolah dan pelaksanaan aktiviti galakan membaca.',
  },
  {
    id: 'KURIKULUM_12_Penyelaras Komuniti Pembelajaran Profesional (PLC) & PAK21',
    kodMySG: 'JK05 [PLC, KBAT & PAK21]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK PLC, PAK21 & Pembudayaan KBAT',
    jawatanRasmi: 'Penyelaras Komuniti Pembelajaran Profesional (PLC) & PAK21',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.2 — Program Peningkatan Kualiti Pengajaran Guru (PLC)',
    deskripsiTugas: 'Menyelaras kitaran PLC panitia (Lesson Study, Peer Coaching, Learning Walks, TSS) dan pendaftaran dalam SPLKPM.',
  },
  {
    id: 'KURIKULUM_13_Penyelaras Pembudayaan KBAT & i-THINK',
    kodMySG: 'JK05 [PLC, KBAT & PAK21]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK PLC, PAK21 & Pembudayaan KBAT',
    jawatanRasmi: 'Penyelaras Pembudayaan KBAT & i-THINK',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.2 & 4.4.1 — Pembudayaan Kemahiran Berfikir Aras Tinggi',
    deskripsiTugas: 'Memantau penerapan elemen KBAT dalam PdPc, pentaksiran dan aktiviti kokurikulum menggunakan instrumen ISPPK.',
  },
  {
    id: 'KURIKULUM_14_Penyelaras Pencerapan PdPc (SKPM Standard 4) & Semakan Hasil Kerja Murid',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pencerapan PdPc (SKPM Standard 4)',
    jawatanRasmi: 'Penyelaras Pencerapan PdPc (SKPM Standard 4) & Semakan Hasil Kerja Murid',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 4.1–4.6 — Pembelajaran dan Pemudahcaraan (PdPc)',
    deskripsiTugas: 'Menyusun takwim pencerapan kendiri/pencerapan klinikal Standard 4 serta jadual semakan buku latihan murid.',
  },
  {
    id: 'KURIKULUM_15_Penyelaras Program Transisi Tahun 1',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Program Transisi Tahun 1',
    jawatanRasmi: 'Penyelaras Program Transisi Tahun 1',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.3 — Kesediaan Murid Tahun 1 (PTTS 2.0)',
    deskripsiTugas: 'Menyelaras Fasa Penyesuaian dan Fasa Kesediaan Program Transisi Tahun 1 selama 4 minggu awal persekolahan.',
  },
  {
    id: 'KURIKULUM_16_Penyelaras MBMMBI',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Dasar MBMMBI & HIP / DLP Sekolah',
    jawatanRasmi: 'Penyelaras MBMMBI',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Memartabatkan Bahasa Malaysia Memperkukuh Bahasa Inggeris (MBMMBI)',
    deskripsiTugas: 'Menyelaras program pengukuhan Bahasa Melayu dan Bahasa Inggeris di bawah dasar MBMMBI serta pemantauan impak aktiviti bahasa.',
  },
  {
    id: 'KURIKULUM_16B_Penyelaras Program HIP / DLP',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Dasar MBMMBI & HIP / DLP Sekolah',
    jawatanRasmi: 'Penyelaras Program HIP / DLP',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Highly Immersive Programme (HIP) & Dual Language Programme (DLP)',
    deskripsiTugas: 'Menyelaras aktiviti persekitaran imersif Bahasa Inggeris (HIP), pelaporan skor kendiri HIP serta sokongan pelaksanaan DLP.',
  },
  {
    id: 'KURIKULUM_16C_Penyelaras TMK / Teknologi Digital',
    kodMySG: 'JK05 [TMK & DIGITAL]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kurikulum Sekolah (JKS)',
    jawatanRasmi: 'Penyelaras TMK / Teknologi Digital',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 2.4.1 & 3.1.2.2 — Integrasi Teknologi Maklumat & Pendidikan Digital',
    deskripsiTugas: 'Menyelaras integrasi TMK / Teknologi Digital dalam PdPc merentas kurikulum, literasi digital murid serta pelaporan kompetensi digital.',
  },
  {
    id: 'KURIKULUM_17_Ketua Panitia Bahasa Cina (BC)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Cina (BC)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Bahasa Cina',
    deskripsiTugas: 'Memimpin Panitia Bahasa Cina, mesyuarat panitia, penyelarasan DSKP/RPT, PCG panitia dan program peningkatan BC.',
  },
  {
    id: 'KURIKULUM_18_Ketua Panitia Bahasa Melayu (BM)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Melayu (BM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Bahasa Melayu',
    deskripsiTugas: 'Memimpin Panitia Bahasa Melayu, mesyuarat panitia, penyelarasan DSKP/RPT, PCG panitia dan program pengukuhan BM.',
  },
  {
    id: 'KURIKULUM_19_Ketua Panitia Bahasa Inggeris (BI)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Inggeris (BI)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Bahasa Inggeris',
    deskripsiTugas: 'Memimpin Panitia Bahasa Inggeris, mesyuarat panitia, penyelarasan CEFR/DSKP/RPT dan program peningkatan BI.',
  },
  {
    id: 'KURIKULUM_20_Ketua Panitia Matematik (MT)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Matematik (MT)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Matematik',
    deskripsiTugas: 'Memimpin Panitia Matematik, mesyuarat panitia, penyelarasan DSKP/RPT dan intervensi penguasaan fakta asas.',
  },
  {
    id: 'KURIKULUM_21_Ketua Panitia Sains (SN)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Sains (SN)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Sains',
    deskripsiTugas: 'Memimpin Panitia Sains, pengurusan Bilik Sains, pelaksanaan KPS/amali wajib dan perbelanjaan PCG Sains.',
  },
  {
    id: 'KURIKULUM_22_Ketua Panitia Sejarah (SEJ)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Sejarah (SEJ)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Sejarah',
    deskripsiTugas: 'Memimpin Panitia Sejarah Tahap 2, pelaksanaan Kajian Kes Sejarah dan sambutan Bulan Kebangsaan.',
  },
  {
    id: 'KURIKULUM_23_Ketua Panitia Reka Bentuk dan Teknologi (RBT)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Reka Bentuk dan Teknologi (RBT)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia RBT',
    deskripsiTugas: 'Memimpin Panitia RBT Tahap 2, pengurusan Bengkel RBT, keselamatan alatan dan projek reka bentuk murid.',
  },
  {
    id: 'KURIKULUM_24_Ketua Panitia Pendidikan Jasmani & Pendidikan Kesihatan (PJPK) / SEGAK',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Jasmani & Pendidikan Kesihatan (PJPK) / SEGAK',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 & 3.1.4.1 — Pengurusan Panitia PJPK & Ujian SEGAK',
    deskripsiTugas: 'Memimpin Panitia PJPK, pengurusan Stor Sukan serta pelaksanaan ujian SEGAK dan BMI 5-9T dua kali setahun.',
  },
  {
    id: 'KURIKULUM_25_Ketua Panitia Pendidikan Seni Visual (PSV)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Seni Visual (PSV)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia PSV',
    deskripsiTugas: 'Memimpin Panitia PSV, perolehan bahan seni PCG dan pameran karya seni visual murid.',
  },
  {
    id: 'KURIKULUM_26_Ketua Panitia Pendidikan Muzik (MZ)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Muzik (MZ)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Pendidikan Muzik',
    deskripsiTugas: 'Memimpin Panitia Pendidikan Muzik, penyelenggaraan alatan muzik dan persembahan kesenian murid.',
  },
  {
    id: 'KURIKULUM_27_Ketua Panitia Pendidikan Islam (PAI)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Islam (PAI)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Pendidikan Islam & j-QAF',
    deskripsiTugas: 'Memimpin Panitia Pendidikan Islam (PAI), pelaksanaan Kem Bestari Solat, Tasmik/e-Pelaporan j-QAF dan penghayatan Adab murid Islam.',
  },
  {
    id: 'KURIKULUM_28_Ketua Panitia Pendidikan Moral (PM)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Moral (PM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Pendidikan Moral',
    deskripsiTugas: 'Memimpin Panitia Pendidikan Moral (PM), mesyuarat panitia, penyelarasan DSKP/RPT serta program pemupukan nilai murni murid.',
  },

  // ======================== 3. HAL EHWAL MURID (19 ITEMS — STD 3.3) ========================
  {
    id: 'HEM_1_Setiausaha Hal Ehwal Murid (HEM)',
    kodMySG: 'JK06 [PENGURUSAN HEM]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Induk Pengurusan Hal Ehwal Murid (HEM)',
    jawatanRasmi: 'Setiausaha Hal Ehwal Murid (HEM)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1 — Ketetapan Pelaksanaan Hal Ehwal Murid',
    deskripsiTugas: 'Mengurus Mesyuarat Jawatankuasa Induk HEM 4 kali setahun, penyelarasan dasar HEM dan pelaporan tahunan.',
  },
  {
    id: 'HEM_2_Ketua Guru Disiplin & Penyelaras SSDM',
    kodMySG: 'JK07 [DISIPLIN & PENGAWAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Lembaga Disiplin & Pengawas Sekolah (SSDM)',
    jawatanRasmi: 'Ketua Guru Disiplin & Penyelaras SSDM',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pengurusan Disiplin Murid',
    deskripsiTugas: 'Memantau peraturan disiplin sekolah, perekodan Amalan Baik & salah laku dalam SSDM serta intervensi sahsiah.',
  },
  {
    id: 'HEM_2B_Penyelaras Aduan & Disiplin Murid',
    kodMySG: 'JK07 [ADUAN & DISIPLIN]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Lembaga Disiplin & Pengawas Sekolah (SSDM)',
    jawatanRasmi: 'Penyelaras Aduan & Disiplin Murid',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pengurusan Aduan & Kes Disiplin Murid',
    deskripsiTugas: 'Menerima, merekod dan menyelaras siasatan aduan murid/ibu bapa (Peti Aduan / Sistem Aduan Disiplin) serta tindakan susulan bersama Guru Disiplin.',
  },
  {
    id: 'HEM_3_Guru Penyelaras Badan Pengawas Sekolah',
    kodMySG: 'JK07 [DISIPLIN & PENGAWAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Lembaga Disiplin & Pengawas Sekolah (SSDM)',
    jawatanRasmi: 'Guru Penyelaras Badan Pengawas Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pembangunan Kepimpinan Pengawas',
    deskripsiTugas: 'Mengurus pelantikan pengawas sekolah, jadual tugasan harian pengawas dan Kursus Kepimpinan Pengawas.',
  },
  {
    id: 'HEM_4_Penyelaras Keselamatan Sekolah (3K — Sekolah Selamat)',
    kodMySG: 'JK08 [PROGRAM 3K]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan 3K (Kebersihan, Kesihatan & Keselamatan)',
    jawatanRasmi: 'Penyelaras Keselamatan Sekolah (3K — Sekolah Selamat)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.3.1 — Pengurusan Keselamatan Murid',
    deskripsiTugas: 'Menyelaras latihan pengungsian bangunan (Fire Drill), pelan laluan kecemasan dan penarafan Sekolah Selamat (SPKS).',
  },
  {
    id: 'HEM_5_Penyelaras Kesihatan, Rawatan & Pergigian Murid (3K)',
    kodMySG: 'JK08 [PROGRAM 3K]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan 3K (Kebersihan, Kesihatan & Keselamatan)',
    jawatanRasmi: 'Penyelaras Kesihatan, Rawatan & Pergigian Murid (3K)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.4.1 — Pengurusan Kesihatan Murid',
    deskripsiTugas: 'Menyelaras buku/rekod kesihatan e-RKM, lawatan imunisasi/pergigian KKM, Bilik Isolasi dan kempen bebas denggi.',
  },
  {
    id: 'HEM_6_Penyelaras Kebersihan, Keceriaan & Pertandingan Kelas Terbersih (3K)',
    kodMySG: 'JK08 [PROGRAM 3K]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan 3K (Kebersihan, Kesihatan & Keselamatan)',
    jawatanRasmi: 'Penyelaras Kebersihan, Keceriaan & Pertandingan Kelas Terbersih (3K)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 2.5.1 & 3.3.4.1 — Pengurusan Kebersihan & Keceriaan',
    deskripsiTugas: 'Menyelaras penilaian kebersihan kelas mingguan, keceriaan tandas sekolah dan gotong-royong perdana.',
  },
  {
    id: 'HEM_7_Penyelaras Rancangan Makanan Tambahan (RMT) & Program Susu Sekolah (PSS)',
    kodMySG: 'JK09 [BANTUAN MURID]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Bantuan Pelajaran Murid (RMT / KWAMP / BAP)',
    jawatanRasmi: 'Penyelaras Rancangan Makanan Tambahan (RMT) & Program Susu Sekolah (PSS)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan Bantuan Pelajaran Murid (RMT/PSS)',
    deskripsiTugas: 'Mengurus pemilihan murid layak RMT, pemantauan menu harian RMT, buku log RMT dan agihan kotak Susu Sekolah.',
  },
  {
    id: 'HEM_8_Penyelaras KWAMP, Bantuan Awal Persekolahan (BAP) & Kebajikan Murid',
    kodMySG: 'JK09 [BANTUAN MURID]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Bantuan Pelajaran Murid (RMT / KWAMP / BAP)',
    jawatanRasmi: 'Penyelaras KWAMP, Bantuan Awal Persekolahan (BAP) & Kebajikan Murid',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan Bantuan Kewangan & Kebajikan Murid',
    deskripsiTugas: 'Mengurus permohonan e-Kasih/KWAMP, agihan BAP, tuntutan Takaful TPSM dan tabung kebajikan murid.',
  },
  {
    id: 'HEM_9_Penyelaras Skim Pinjaman Buku Teks (SPBT / BOSS)',
    kodMySG: 'JK10 [SPBT / BOSS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Skim Pinjaman Buku Teks (SPBT)',
    jawatanRasmi: 'Penyelaras Skim Pinjaman Buku Teks (SPBT / BOSS)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan Skim Pinjaman Buku Teks',
    deskripsiTugas: 'Mengurus pesanan buku teks eSPBT, pengagihan/pemulangan buku teks, buku stok dan Bilik Operasi SPBT (BOSS).',
  },
  {
    id: 'HEM_10_Guru Bimbingan & Kaunseling',
    kodMySG: 'JK11 [BIMBINGAN & KAUNSELING]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Bimbingan, Kaunseling & Guru Penyayang',
    jawatanRasmi: 'Guru Bimbingan & Kaunseling',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.6.1 & 3.3.6.2 — Bimbingan & Pentaksiran Psikometrik',
    deskripsiTugas: 'Melaksanakan sesi bimbingan individu/kelompok, Pentaksiran Psikometrik (PPsi) serta intervensi kesejahteraan emosi murid.',
  },
  {
    id: 'HEM_10B_Penyelaras Amalan Guru Penyayang',
    kodMySG: 'JK11 [GURU PENYAYANG]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Bimbingan, Kaunseling & Guru Penyayang',
    jawatanRasmi: 'Penyelaras Amalan Guru Penyayang',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.6.1 — Pelaksanaan Amalan Guru Penyayang & Ziarah Cakna',
    deskripsiTugas: 'Menyelaras program mengalu-alukan kehadiran murid di pintu pagar, sambutan hari lahir murid, Ziarah Cakna dan budaya sekolah penyayang.',
  },
  {
    id: 'HEM_10C_Penyelaras Program Mentor-Mentee',
    kodMySG: 'JK11 [MENTOR-MENTEE]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Bimbingan, Kaunseling & Guru Penyayang',
    jawatanRasmi: 'Penyelaras Program Mentor-Mentee',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.6.1 — Pengurusan Program Mentor-Mentee Sekolah',
    deskripsiTugas: 'Menyusun agihan kumpulan Mentor-Mentee guru-murid, modul perjumpaan bulanan dan perekodan laporan kemajuan sahsiah mentee.',
  },
  {
    id: 'HEM_11_Penyelaras Pendaftaran Murid, APDM / idMe & Kehadiran Murid',
    kodMySG: 'JK06 [PENGURUSAN HEM]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Induk Pengurusan Hal Ehwal Murid (HEM)',
    jawatanRasmi: 'Penyelaras Pendaftaran Murid, APDM / idMe & Kehadiran Murid',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1 & 3.3.2.1 — Pengurusan Enrolmen & Kehadiran Murid',
    deskripsiTugas: 'Memantau pengisian kehadiran harian e-Kehadiran, kemas kini profil murid APDM/idMe dan surat amaran ponteng.',
  },
  {
    id: 'HEM_12_Penyelaras Pendidikan Pencegahan Dadah (PPDa)',
    kodMySG: 'JK07 [DISIPLIN & PENGAWAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pendidikan Pencegahan Dadah (PPDa) & KPJ',
    jawatanRasmi: 'Penyelaras Pendidikan Pencegahan Dadah (PPDa)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Program Pendidikan Pencegahan Dadah (PPDa)',
    deskripsiTugas: 'Menyelaras Minggu Anti-Dadah, sudut/lorong PPDa dan mesej 5 Minit Anti-Dadah/Rokok/Vape.',
  },
  {
    id: 'HEM_13_Penyelaras Kelab Pencegahan Jenayah (KPJ)',
    kodMySG: 'JK07 [DISIPLIN & PENGAWAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pendidikan Pencegahan Dadah (PPDa) & KPJ',
    jawatanRasmi: 'Penyelaras Kelab Pencegahan Jenayah (KPJ)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 & 3.3.3.1 — Pencegahan Salah Laku & Buli',
    deskripsiTugas: 'Menyelaras kempen anti-buli, gangguan seksual dan kerjasama dengan Pegawai Perhubungan Sekolah (PPS PDRM).',
  },
  {
    id: 'HEM_14_Guru Kelas Tahun 1',
    kodMySG: 'GK01 [GURU KELAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Kelas & Kebajikan Murid',
    jawatanRasmi: 'Guru Kelas Tahun 1',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1–3.3.5.1 — Pengurusan Murid & Kebajikan Kelas Tahun 1',
    deskripsiTugas: 'Mengurus kehadiran harian Tahun 1, pengemaskinian profil APDM/idMe, pelaporan PBD/UASA dan kebajikan murid.',
  },
  {
    id: 'HEM_15_Guru Kelas Tahun 2',
    kodMySG: 'GK01 [GURU KELAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Kelas & Kebajikan Murid',
    jawatanRasmi: 'Guru Kelas Tahun 2',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1–3.3.5.1 — Pengurusan Murid & Kebajikan Kelas Tahun 2',
    deskripsiTugas: 'Mengurus kehadiran harian Tahun 2, pengemaskinian profil APDM/idMe, pelaporan PBD/UASA dan kebajikan murid.',
  },
  {
    id: 'HEM_16_Guru Kelas Tahun 3',
    kodMySG: 'GK01 [GURU KELAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Kelas & Kebajikan Murid',
    jawatanRasmi: 'Guru Kelas Tahun 3',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1–3.3.5.1 — Pengurusan Murid & Kebajikan Kelas Tahun 3',
    deskripsiTugas: 'Mengurus kehadiran harian Tahun 3, pengemaskinian profil APDM/idMe, pelaporan PBD/UASA dan kebajikan murid.',
  },
  {
    id: 'HEM_17_Guru Kelas Tahun 4',
    kodMySG: 'GK01 [GURU KELAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Kelas & Kebajikan Murid',
    jawatanRasmi: 'Guru Kelas Tahun 4',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1–3.3.5.1 — Pengurusan Murid & Kebajikan Kelas Tahun 4',
    deskripsiTugas: 'Mengurus kehadiran harian Tahun 4, pengemaskinian profil APDM/idMe, pelaporan PBD/UASA/PAJSK dan kebajikan murid.',
  },
  {
    id: 'HEM_18_Guru Kelas Tahun 5',
    kodMySG: 'GK01 [GURU KELAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Kelas & Kebajikan Murid',
    jawatanRasmi: 'Guru Kelas Tahun 5',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1–3.3.5.1 — Pengurusan Murid & Kebajikan Kelas Tahun 5',
    deskripsiTugas: 'Mengurus kehadiran harian Tahun 5, pengemaskinian profil APDM/idMe, pelaporan PBD/UASA/PAJSK dan kebajikan murid.',
  },
  {
    id: 'HEM_19_Guru Kelas Tahun 6',
    kodMySG: 'GK01 [GURU KELAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Kelas & Kebajikan Murid',
    jawatanRasmi: 'Guru Kelas Tahun 6',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1–3.3.5.1 — Pengurusan Murid & Transisi Sekolah Menengah Tahun 6',
    deskripsiTugas: 'Mengurus kehadiran harian Tahun 6, pelaporan PBD/UASA/PAJSK/PPsi serta permohonan penempatan Tingkatan 1.',
  },

  // ======================== 4. KOKURIKULUM (33 ITEMS — STD 3.2 & STD 5) ========================
  {
    id: 'KOKURIKULUM_1_Setiausaha Kokurikulum',
    kodMySG: 'JK12 [PENGURUSAN KOKURIKULUM]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kokurikulum & PAJSK',
    jawatanRasmi: 'Setiausaha Kokurikulum',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.1.1 — Ketetapan & Pengurusan Kokurikulum Sekolah',
    deskripsiTugas: 'Menyelaras takwim perjumpaan mingguan (12x setahun), mesyuarat JK Kokurikulum, fail induk unit serta dokumentasi aktiviti kokurikulum.',
  },
  {
    id: 'KOKURIKULUM_2_Setiausaha Sukan & Stor Sukan',
    kodMySG: 'JK13 [PEMBANGUNAN SUKAN & 1M1S]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pembangunan Sukan Sekolah & 1M1S',
    jawatanRasmi: 'Setiausaha Sukan & Stor Sukan',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 & 3.2.6.1 — Pengurusan Sukan Sekolah & Stor Sukan',
    deskripsiTugas: 'Menyelaras pengurusan sukan sekolah, inventori/keselamatan Stor Sukan, latihan Rumah Sukan, 1M1S dan penyertaan MSSR.',
  },
  {
    id: 'KOKURIKULUM_15_Penyelaras Data Pentaksiran PAJSK',
    kodMySG: 'JK12 [DATA PAJSK]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kokurikulum & PAJSK',
    jawatanRasmi: 'Penyelaras Data Pentaksiran PAJSK',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.7.1 — Pengurusan Data Pentaksiran Aktiviti Jasmani, Sukan & Kokurikulum (PAJSK)',
    deskripsiTugas: 'Menyelaras semakan data kehadiran, pengisian skor PAJSK dalam sistem KPM/idMe dan pengesahan pelaporan tahunan murid.',
  },
  {
    id: 'KOKURIKULUM_3_Guru Penasihat Unit Kokurikulum',
    kodMySG: 'JK12 [GURU PENASIHAT UNIT]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kokurikulum & PAJSK',
    jawatanRasmi: 'Guru Penasihat Unit Kokurikulum',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.2–3.2.4 — Bimbingan & Pemantauan Unit Kokurikulum',
    deskripsiTugas: 'Membimbing murid dalam perjumpaan mingguan unit beruniform, kelab/persatuan dan sukan/permainan serta merekod kehadiran.',
  },
  {
    id: 'KOKURIKULUM_4_Penyelaras RIMUP & Lawatan',
    kodMySG: 'JK12 [RIMUP & LAWATAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kokurikulum & PAJSK',
    jawatanRasmi: 'Penyelaras RIMUP & Lawatan',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.1.1 & 2.6.1 — Program RIMUP & Lawatan Sambil Belajar',
    deskripsiTugas: 'Menyelaras program integrasi RIMUP peringkat kokurikulum serta permohonan/SOP lawatan sambil belajar murid.',
  },
  {
    id: 'KOKURIKULUM_5_Ketua Rumah Sukan',
    kodMySG: 'JK13 [RUMAH SUKAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pembangunan Sukan Sekolah & 1M1S',
    jawatanRasmi: 'Ketua Rumah Sukan',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.6.1 — Pengurusan Rumah Sukan & Sukan Untuk Semua',
    deskripsiTugas: 'Menyelaras agihan ahli rumah sukan, jadual latihan rumah sukan dan penyertaan acara sukan tahunan.',
  },
  {
    id: 'KOKURIKULUM_12_Penyelaras Pembangunan Bakat & Jurulatih Pasukan Sekolah',
    kodMySG: 'JK13 [PEMBANGUNAN BAKAT]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pembangunan Sukan Sekolah & 1M1S',
    jawatanRasmi: 'Penyelaras Pembangunan Bakat & Jurulatih Pasukan Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 & 3.2.5.1 — Program Pembangunan Bakat & Pasukan Elit Sekolah',
    deskripsiTugas: 'Menyelaras pemilihan atlet/pasukan sekolah, latihan intensif jurulatih dan persediaan kejohanan MSSR/MSSM.',
  },
  {
    id: 'KOKURIKULUM_13_Penyelaras Kejohanan Sukan Tahunan & Merentas Desa',
    kodMySG: 'JK13 [KEJOHANAN SUKAN & MERENTAS DESA]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pembangunan Sukan Sekolah & 1M1S',
    jawatanRasmi: 'Penyelaras Kejohanan Sukan Tahunan & Merentas Desa',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.6.1 — Pengurusan Kejohanan Olahraga Tahunan & Merentas Desa',
    deskripsiTugas: 'Menyelaras jawatankuasa kerja, jadual acara, trek laluan dan keputusan rasmi Kejohanan Sukan Tahunan serta Merentas Desa.',
  },
  {
    id: 'KOKURIKULUM_14_Penyelaras PALS (Program Alam Sekitar)',
    kodMySG: 'JK12 [PALS & ALAM SEKITAR]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kokurikulum & PAJSK',
    jawatanRasmi: 'Penyelaras PALS (Program Alam Sekitar)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.2.1 — Program Kelestarian Alam Sekitar (PALS)',
    deskripsiTugas: 'Menyelaras aktiviti Pendidikan Alam Sekitar (PALS), kempen kitar semula dan projek kelestarian alam peringkat sekolah.',
  },
  ...[1, 2, 3, 4, 5, 6].map((slot): MySGJawatankuasaItem => ({
    id: `KOKURIKULUM_UB_${slot}_Penyelaras Unit Badan Beruniform ${slot}`,
    kodMySG: 'PM02 [UNIT BERUNIFORM]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Unit Badan Beruniform Sekolah',
    jawatanRasmi: `Penyelaras Unit Badan Beruniform ${slot}`,
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.3.1 — Pengurusan Badan Beruniform',
    deskripsiTugas: 'Menyelaras aktiviti dan perjumpaan mingguan unit badan beruniform, ujian kenaikan pangkat serta rekod PAJSK (jawatan pilihan / boleh dikosongkan mengikut bilangan unit aktif).',
    isOptionalSlot: true,
  })),
  ...[1, 2, 3, 4, 5, 6].map((slot): MySGJawatankuasaItem => ({
    id: `KOKURIKULUM_KP_${slot}_Penyelaras Unit Kelab dan Persatuan ${slot}`,
    kodMySG: 'PM03 [KELAB & PERSATUAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Unit Kelab dan Persatuan Sekolah',
    jawatanRasmi: `Penyelaras Unit Kelab dan Persatuan ${slot}`,
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.2.1 — Pengurusan Kelab dan Persatuan',
    deskripsiTugas: 'Menyelaras pendaftaran ahli, perjumpaan mingguan unit kelab dan persatuan serta projek murid (jawatan pilihan / boleh dikosongkan mengikut bilangan kelab aktif).',
    isOptionalSlot: true,
  })),
  ...[1, 2, 3, 4, 5, 6].map((slot): MySGJawatankuasaItem => ({
    id: `KOKURIKULUM_SP_${slot}_Penyelaras Unit Sukan dan Permainan (1M1S) ${slot}`,
    kodMySG: 'PM04 [SUKAN & PERMAINAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Unit Sukan dan Permainan (1M1S)',
    jawatanRasmi: `Penyelaras Unit Sukan dan Permainan (1M1S) ${slot}`,
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 — Pengurusan Unit Sukan dan Permainan (1M1S)',
    deskripsiTugas: 'Menyelaras latihan kemahiran asas unit sukan dan permainan (1M1S) serta pertandingan antara rumah (jawatan pilihan / boleh dikosongkan mengikut bilangan unit aktif).',
    isOptionalSlot: true,
  })),
  {
    id: 'KOKURIKULUM_6_Penyelaras Koakademik Bahasa Cina (BC)',
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-BC',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Cina (BC)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Program Kecemerlangan Koakademik BC',
    deskripsiTugas: 'Menyelaras latihan intensif dan penyertaan pertandingan syarahan, kaligrafi, deklamasi sajak & penulisan Bahasa Cina.',
  },
  {
    id: 'KOKURIKULUM_7_Penyelaras Koakademik Bahasa Melayu (BM)',
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-BM',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Melayu (BM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Program Kecemerlangan Koakademik BM',
    deskripsiTugas: 'Menyelaras latihan intensif dan penyertaan pertandingan syarahan/ujian bertulis Piala Perpaduan & bercerita Bahasa Melayu.',
  },
  {
    id: 'KOKURIKULUM_8_Penyelaras Koakademik Bahasa Inggeris (BI)',
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-BI',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Inggeris (BI)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Program Kecemerlangan Koakademik BI',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan Storytelling, Public Speaking, Poetry Recitation & Dare to Spell Bahasa Inggeris.',
  },
  {
    id: 'KOKURIKULUM_9_Penyelaras Koakademik STEM (Sains, Matematik & RBT)',
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-STEM',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik STEM (Sains, Matematik & RBT)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Program Kecemerlangan Koakademik STEM',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan Karnival STEM, Kuiz Sains/Matematik, Robotik dan Inovasi Digital.',
  },
  {
    id: 'KOKURIKULUM_10_Penyelaras Koakademik Kesenian & Kebudayaan',
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-SENI',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Kesenian & Kebudayaan',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Program Kecemerlangan Kesenian & Kebudayaan',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan pertandingan lukisan, nyanyian, tarian kebudayaan dan apresiasi seni.',
  },
  {
    id: 'KOKURIKULUM_11_Penyelaras Koakademik Pendidikan Islam (MTQ / Adab) & Moral',
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-AGAMA',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Pendidikan Islam (MTQ / Adab) & Moral',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Program Kecemerlangan MTQ, Adab & Nilai',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan Mahrajan Al-Quran (MTQ), Festival Nasyid dan pertandingan penghayatan nilai murni.',
  },
];

export interface TeacherWorkloadRadarItem {
  teacherId: string;
  teacherName: string;
  email: string;
  totalMata: number;
  jrMata: number;
  positionCount: number;
  beratCount: number;
  sederhanaCount: number;
  ringanCount: number;
  positions: MySGJawatankuasaItem[];
  ahliCount: number;
  ahliPositions: MySGJawatankuasaItem[];
}

export interface GroupedJKIndukCommittee {
  indukKey: string;
  jawatankuasaInduk: string;
  pillar: MySGPillar;
  skpmBucket: MySGSkpmBucket;
  primaryKodMySG: string;
  jrPositions: MySGJawatankuasaItem[];
  appointedJrTeachers: {
    id: string;
    teacherId: string;
    teacherName: string;
    jawatanRasmi: string;
    kodMySG: string;
    mataBeban: number;
    tahapBeban: MySGTahapBeban;
  }[];
  ahliList: MySGAhliItem[];
}

export function normalizeJawatankuasaIndukKey(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'JK_UMUM';
  const upper = trimmed.toUpperCase().replace(/\s+/g, ' ');
  // Group standalone "Panitia ..." or "JK Panitia ..." under "JK PANITIA MATA PELAJARAN"
  if (/^(?:JK\s+)?PANITIA\b/i.test(upper)) {
    return 'JK PANITIA MATA PELAJARAN';
  }
  if (/^JK\s+(?:UNIT\s+)?(?:BADAN\s+)?BERUNIFORM(\s+SEKOLAH)?$/i.test(upper)) {
    return 'JK UNIT BADAN BERUNIFORM SEKOLAH';
  }
  if (/^JK\s+(?:UNIT\s+)?KELAB\s*(?:DAN|&)\s*PERSATUAN(\s+SEKOLAH)?$/i.test(upper)) {
    return 'JK UNIT KELAB DAN PERSATUAN SEKOLAH';
  }
  if (/^JK\s+(?:(?:UNIT|KELAB)\s+)?SUKAN\s*(?:DAN|&)\s*PERMAINAN(?:\s*\(1M1S\))?$/i.test(upper)) {
    return 'JK UNIT SUKAN DAN PERMAINAN (1M1S)';
  }
  if (/^JK\s+PUSAT\s+SUMBER\s+SEKOLAH(?:\s*\(PSS\))?\s*(?:&|DAN)\s*NILAM$/i.test(upper)) {
    return 'JK PUSAT SUMBER SEKOLAH & NILAM';
  }
  if (/^JK\s+DASAR\s+MBMMBI\s*(?:&|DAN)\s*HIP(?:\s*\/\s*DLP)?\s+SEKOLAH$/i.test(upper)) {
    return 'JK DASAR MBMMBI & HIP / DLP SEKOLAH';
  }
  if (/^JK\s+PENGURUSAN\s+ASET\s+ALIH\s+KERAJAAN(\s*\(JKPAK\))?$/i.test(upper)) {
    return 'JK PENGURUSAN ASET ALIH KERAJAAN (JKPAK)';
  }
  return upper;
}

export function getCanonicalJawatankuasaIndukTitle(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'Jawatankuasa Umum';
  if (/^(?:JK\s+)?PANITIA\b/i.test(trimmed)) {
    return 'JK Panitia Mata Pelajaran';
  }
  if (/^JK\s+(?:UNIT\s+)?(?:BADAN\s+)?BERUNIFORM(\s+SEKOLAH)?$/i.test(trimmed)) {
    return 'JK Unit Badan Beruniform Sekolah';
  }
  if (/^JK\s+(?:UNIT\s+)?KELAB\s*(?:DAN|&)\s*PERSATUAN(\s+SEKOLAH)?$/i.test(trimmed)) {
    return 'JK Unit Kelab dan Persatuan Sekolah';
  }
  if (/^JK\s+(?:(?:UNIT|KELAB)\s+)?SUKAN\s*(?:DAN|&)\s*PERMAINAN(?:\s*\(1M1S\))?$/i.test(trimmed)) {
    return 'JK Unit Sukan dan Permainan (1M1S)';
  }
  if (/^JK\s+PUSAT\s+SUMBER\s+SEKOLAH(?:\s*\(PSS\))?\s*(?:&|DAN)\s*NILAM$/i.test(trimmed)) {
    return 'JK Pusat Sumber Sekolah & NILAM';
  }
  if (/^JK\s+DASAR\s+MBMMBI\s*(?:&|DAN)\s*HIP(?:\s*\/\s*DLP)?\s+SEKOLAH$/i.test(trimmed)) {
    return 'JK Dasar MBMMBI & HIP / DLP Sekolah';
  }
  if (/^JK\s+PENGURUSAN\s+ASET\s+ALIH\s+KERAJAAN(\s*\(JKPAK\))?$/i.test(trimmed)) {
    return 'JK Pengurusan Aset Alih Kerajaan (JKPAK)';
  }
  return trimmed;
}

const KOKO_PENYELARAS_SLOT_GROUPS = [
  {
    key: 'UB',
    idPrefix: 'KOKURIKULUM_UB',
    jawatankuasaInduk: 'JK Unit Badan Beruniform Sekolah',
    kodMySG: 'PM02 [UNIT BERUNIFORM]',
    titlePrefix: 'Penyelaras Unit Badan Beruniform',
    slotRegex: /^PENYELARAS\s+(?:UNIT\s+)?(?:BADAN\s+)?BERUNIFORM\s*([1-6])$/i,
    legacyRegex: /PENYELARAS.*(?:UNIT|BADAN)\s+BERUNIFORM/i,
  },
  {
    key: 'KP',
    idPrefix: 'KOKURIKULUM_KP',
    jawatankuasaInduk: 'JK Unit Kelab dan Persatuan Sekolah',
    kodMySG: 'PM03 [KELAB & PERSATUAN]',
    titlePrefix: 'Penyelaras Unit Kelab dan Persatuan',
    slotRegex: /^PENYELARAS\s+(?:UNIT\s+)?KELAB\s*(?:&|DAN)\s*PERSATUAN\s*([1-6])$/i,
    legacyRegex: /PENYELARAS.*KELAB\s*(?:&|DAN)\s*PERSATUAN/i,
  },
  {
    key: 'SP',
    idPrefix: 'KOKURIKULUM_SP',
    jawatankuasaInduk: 'JK Unit Sukan dan Permainan (1M1S)',
    kodMySG: 'PM04 [SUKAN & PERMAINAN]',
    titlePrefix: 'Penyelaras Unit Sukan dan Permainan (1M1S)',
    slotRegex: /^PENYELARAS\s+(?:(?:UNIT|KELAB)\s+)?SUKAN\s*(?:&|DAN)\s*PERMAINAN(?:\s*\(1M1S\))?\s*([1-6])$/i,
    legacyRegex: /PENYELARAS.*(?:(?:UNIT|KELAB)\s+)?SUKAN\s*(?:&|DAN)\s*PERMAINAN/i,
  },
] as const;

const ASET_CANONICAL_TITLES = [
  'Pegawai Aset',
  'Pembantu Pegawai Aset',
  'Pegawai Stor',
  'Pegawai Pemverifikasi Stor',
  'Lembaga Pemeriksa Pelupusan 1',
  'Lembaga Pemeriksa Pelupusan 2',
  'Pegawai Pendaftar 1',
  'Pegawai Pendaftar 2',
  'Pegawai Penerima 1',
  'Pegawai Penerima 2',
  'Pegawai Pemeriksa 1',
  'Pegawai Pemeriksa 2',
] as const;

const ASET_DUAL_SLOT_BASES = [
  {
    baseTitle: 'Lembaga Pemeriksa Pelupusan',
    slot1Id: 'PENTADBIRAN_ASET_3_1_Lembaga Pemeriksa Pelupusan 1',
    slot2Id: 'PENTADBIRAN_ASET_3_2_Lembaga Pemeriksa Pelupusan 2',
  },
  {
    baseTitle: 'Pegawai Pendaftar',
    slot1Id: 'PENTADBIRAN_ASET_5_1_Pegawai Pendaftar 1',
    slot2Id: 'PENTADBIRAN_ASET_5_2_Pegawai Pendaftar 2',
  },
  {
    baseTitle: 'Pegawai Penerima',
    slot1Id: 'PENTADBIRAN_ASET_6_1_Pegawai Penerima 1',
    slot2Id: 'PENTADBIRAN_ASET_6_2_Pegawai Penerima 2',
  },
  {
    baseTitle: 'Pegawai Pemeriksa',
    slot1Id: 'PENTADBIRAN_ASET_7_1_Pegawai Pemeriksa 1',
    slot2Id: 'PENTADBIRAN_ASET_7_2_Pegawai Pemeriksa 2',
  },
] as const;

const KURIKULUM_PANITIA_MATCHERS: Array<{
  defaultId: string;
  regex: RegExp;
}> = [
  { defaultId: 'KURIKULUM_17_Ketua Panitia Bahasa Cina (BC)', regex: /\bBC\b|BAHASA\s+CINA/i },
  { defaultId: 'KURIKULUM_18_Ketua Panitia Bahasa Melayu (BM)', regex: /\bBM\b|BAHASA\s+MELAYU/i },
  { defaultId: 'KURIKULUM_19_Ketua Panitia Bahasa Inggeris (BI)', regex: /\bBI\b|BAHASA\s+INGGERIS/i },
  { defaultId: 'KURIKULUM_20_Ketua Panitia Matematik (MT)', regex: /\bMT\b|MATEMATIK/i },
  { defaultId: 'KURIKULUM_21_Ketua Panitia Sains (SN)', regex: /\bSN\b|\bSAINS\b/i },
  { defaultId: 'KURIKULUM_22_Ketua Panitia Sejarah (SEJ)', regex: /\bSEJ\b|SEJARAH/i },
  {
    defaultId: 'KURIKULUM_23_Ketua Panitia Reka Bentuk dan Teknologi (RBT)',
    regex: /\bRBT\b|REKA\s+BENTUK/i,
  },
  {
    defaultId:
      'KURIKULUM_24_Ketua Panitia Pendidikan Jasmani & Pendidikan Kesihatan (PJPK) / SEGAK',
    regex: /\bPJPK\b|\bPJ\b|JASMANI/i,
  },
  {
    defaultId: 'KURIKULUM_25_Ketua Panitia Pendidikan Seni Visual (PSV)',
    regex: /\bPSV\b|SENI\s+VISUAL/i,
  },
  { defaultId: 'KURIKULUM_26_Ketua Panitia Pendidikan Muzik (MZ)', regex: /\bMZ\b|MUZIK/i },
  {
    defaultId: 'KURIKULUM_27_Ketua Panitia Pendidikan Islam (PAI)',
    regex: /\bPAI\b|PENDIDIKAN\s+ISLAM/i,
  },
  {
    defaultId: 'KURIKULUM_28_Ketua Panitia Pendidikan Moral (PM)',
    regex: /\bPM\b|PENDIDIKAN\s+MORAL/i,
  },
];

export function isOptionalMySGSlot(
  item: Pick<MySGJawatankuasaItem, 'jawatanRasmi' | 'isOptionalSlot'>
): boolean {
  if (item.isOptionalSlot) return true;
  const title = (item.jawatanRasmi || '').trim();
  return KOKO_PENYELARAS_SLOT_GROUPS.some((g) => g.slotRegex.test(title));
}

export function getKokoCategoryFromMysgItem(
  item: Pick<
    MySGJawatankuasaItem,
    'id' | 'kodMySG' | 'pillar' | 'jawatanRasmi' | 'jawatankuasaInduk' | 'kokoCategory'
  >
): 'uniform' | 'club' | 'sport' | null {
  if (item.kokoCategory === 'uniform' || item.kokoCategory === 'club' || item.kokoCategory === 'sport') {
    return item.kokoCategory;
  }
  if (item.pillar !== 'KOKURIKULUM') return null;
  const upperTitle = (item.jawatanRasmi || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const upperInduk = (item.jawatankuasaInduk || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const upperKod = (item.kodMySG || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const upperId = (item.id || '').replace(/\s+/g, ' ').trim().toUpperCase();

  if (
    upperTitle.includes('KOAKADEMIK') ||
    upperKod.includes('KOAKADEMIK') ||
    upperTitle.includes('SETIAUSAHA') ||
    upperTitle.includes('PAJSK') ||
    upperTitle.includes('RIMUP')
  ) {
    return null;
  }

  if (
    upperKod.includes('PM02') ||
    upperId.startsWith('KOKURIKULUM_UB') ||
    upperTitle.includes('BADAN BERUNIFORM') ||
    upperInduk.includes('BADAN BERUNIFORM')
  ) {
    return 'uniform';
  }
  if (
    upperKod.includes('PM03') ||
    upperId.startsWith('KOKURIKULUM_KP') ||
    upperTitle.includes('KELAB DAN PERSATUAN') ||
    upperTitle.includes('KELAB & PERSATUAN') ||
    upperInduk.includes('KELAB DAN PERSATUAN')
  ) {
    return 'club';
  }
  if (
    upperKod.includes('PM04') ||
    upperId.startsWith('KOKURIKULUM_SP') ||
    upperTitle.includes('SUKAN DAN PERMAINAN') ||
    upperTitle.includes('SUKAN & PERMAINAN') ||
    upperInduk.includes('SUKAN DAN PERMAINAN')
  ) {
    return 'sport';
  }
  return null;
}

export function isKokoUnitPenyelarasItem(
  item: Pick<
    MySGJawatankuasaItem,
    'id' | 'kodMySG' | 'pillar' | 'jawatanRasmi' | 'jawatankuasaInduk' | 'kokoCategory'
  >
): boolean {
  if (item.pillar !== 'KOKURIKULUM') return false;
  const cat = getKokoCategoryFromMysgItem(item);
  if (!cat) return false;
  const titleUpper = (item.jawatanRasmi || '').replace(/\s+/g, ' ').trim().toUpperCase();
  return (
    titleUpper.startsWith('PENYELARAS') ||
    KOKO_PENYELARAS_SLOT_GROUPS.some((g) => g.slotRegex.test(titleUpper))
  );
}

export function validateMySGCatalogAssignments(items: MySGJawatankuasaItem[]): {
  valid: boolean;
  assignedCount: number;
  optionalEmptyCount: number;
} {
  const assignedCount = items.filter((i) =>
    Boolean((i.assignedTeacherId || '').trim() || (i.assignedTeacherName || '').trim())
  ).length;
  const optionalEmptyCount = items.filter(
    (i) =>
      isOptionalMySGSlot(i) &&
      !(i.assignedTeacherId || '').trim() &&
      !(i.assignedTeacherName || '').trim()
  ).length;
  // Partial/empty JR slots (especially the 18 Kokurikulum Penyelaras slots & Aset roles) are valid and never block saving.
  return {
    valid: true,
    assignedCount,
    optionalEmptyCount,
  };
}

export function resolveCanonicalMySGTeacherName(
  teacherId?: string | null,
  teacherName?: string | null,
  personnel: Array<{ id?: string; name?: string }> = []
): string {
  const tId = String(teacherId || '').trim();
  const rawName = String(teacherName || '').replace(/\s+/g, ' ').trim();
  if (tId && Array.isArray(personnel) && personnel.length > 0) {
    const byId = personnel.find((p) => String(p?.id || '').trim() === tId);
    const matchedName = String(byId?.name || '').replace(/\s+/g, ' ').trim();
    if (matchedName) return matchedName.toUpperCase();
  }
  if (rawName && Array.isArray(personnel) && personnel.length > 0) {
    const upper = rawName.toUpperCase();
    const byName = personnel.find(
      (p) => String(p?.name || '').replace(/\s+/g, ' ').trim().toUpperCase() === upper
    );
    if (byName?.name) {
      return String(byName.name).replace(/\s+/g, ' ').trim().toUpperCase();
    }
  }
  return rawName.toUpperCase();
}

export function resolveMySGItemsWithPersonnel(
  items: MySGJawatankuasaItem[],
  personnel: Array<{ id?: string; name?: string }> = []
): MySGJawatankuasaItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (!Array.isArray(personnel) || personnel.length === 0) return items;
  return items.map((item) => {
    const resolvedHolder = resolveCanonicalMySGTeacherName(
      item.assignedTeacherId,
      item.assignedTeacherName,
      personnel
    );
    const resolvedAhli = Array.isArray(item.ahliList)
      ? item.ahliList.map((a) => ({
          ...a,
          teacherName: resolveCanonicalMySGTeacherName(a.teacherId, a.teacherName, personnel),
        }))
      : item.ahliList;
    const resolvedCo = Array.isArray(item.kokoPenasihatBersama)
      ? item.kokoPenasihatBersama.map((co) => ({
          ...co,
          teacherName: resolveCanonicalMySGTeacherName(co.teacherId, co.teacherName, personnel),
        }))
      : item.kokoPenasihatBersama;

    return {
      ...item,
      assignedTeacherName:
        item.assignedTeacherId || item.assignedTeacherName ? resolvedHolder : '',
      ...(resolvedAhli !== undefined ? { ahliList: resolvedAhli } : {}),
      ...(resolvedCo !== undefined ? { kokoPenasihatBersama: resolvedCo } : {}),
    };
  });
}

export function buildGroupedJKCommittees(
  items: MySGJawatankuasaItem[],
  personnel?: Array<{ id?: string; name?: string }>
): GroupedJKIndukCommittee[] {
  const map = new Map<string, GroupedJKIndukCommittee>();
  const sourceItems =
    Array.isArray(personnel) && personnel.length > 0
      ? resolveMySGItemsWithPersonnel(items, personnel)
      : items;

  sourceItems.forEach((item, idx) => {
    const indukKey = normalizeJawatankuasaIndukKey(item.jawatankuasaInduk);
    const canonicalTitle = getCanonicalJawatankuasaIndukTitle(item.jawatankuasaInduk);
    const itemId = getMySGItemId(item, idx);

    let group = map.get(indukKey);
    if (!group) {
      group = {
        indukKey,
        jawatankuasaInduk: canonicalTitle,
        pillar: item.pillar,
        skpmBucket: item.skpmBucket,
        primaryKodMySG: item.kodMySG,
        jrPositions: [],
        appointedJrTeachers: [],
        ahliList: [],
      };
      map.set(indukKey, group);
    }

    group.jrPositions.push({ ...item, id: itemId });

    if (item.assignedTeacherId || item.assignedTeacherName) {
      group.appointedJrTeachers.push({
        id: itemId,
        teacherId: (item.assignedTeacherId || '').trim(),
        teacherName: (item.assignedTeacherName || '').trim().toUpperCase(),
        jawatanRasmi: item.jawatanRasmi,
        kodMySG: item.kodMySG,
        mataBeban:
          Number(item.mataBeban) ||
          (item.tahapBeban === 'BERAT' ? 3 : item.tahapBeban === 'SEDERHANA' ? 2 : 1),
        tahapBeban: item.tahapBeban,
      });
    }
  });

  // Populate deduplicated AJK list per committee, excluding any teacher already appointed as JR in that committee
  for (const group of map.values()) {
    const jrTeacherIds = new Set(
      group.appointedJrTeachers.map((t) => t.teacherId).filter(Boolean)
    );
    const jrTeacherNames = new Set(
      group.appointedJrTeachers.map((t) => t.teacherName.toUpperCase()).filter(Boolean)
    );

    const seenAhli = new Set<string>();
    const dedupedAhli: MySGAhliItem[] = [];

    group.jrPositions.forEach((jr) => {
      if (!Array.isArray(jr.ahliList)) return;
      jr.ahliList.forEach((ahli) => {
        const tId = (ahli.teacherId || '').trim();
        const tName = (ahli.teacherName || '').trim().toUpperCase();
        if (!tId && !tName) return;
        // Skip if already holding a JR role (Setiausaha/Penyelaras/Ketua) in this same JK Induk
        if ((tId && jrTeacherIds.has(tId)) || (tName && jrTeacherNames.has(tName))) {
          return;
        }
        const uniqueKey = tId || tName;
        if (seenAhli.has(uniqueKey) || (tName && seenAhli.has(tName))) return;
        seenAhli.add(uniqueKey);
        if (tName) seenAhli.add(tName);
        dedupedAhli.push({ teacherId: tId, teacherName: tName });
      });
    });

    group.ahliList = dedupedAhli;
  }

  return Array.from(map.values());
}

/**
 * Normalizes items so that each item has a unique `id` (${komponenKey}_${rowNumber}_${jawatanRasmi}),
 * and for each Jawatankuasa Induk, `ahliList` is stored only on its primary JR item
 * while automatically filtering out teachers who hold a JR role in that same Jawatankuasa Induk.
 */
export function normalizeMySGItemsJKAhli(
  items: MySGJawatankuasaItem[]
): MySGJawatankuasaItem[] {
  const groups = buildGroupedJKCommittees(items);
  const groupByKey = new Map<string, GroupedJKIndukCommittee>();
  groups.forEach((g) => groupByKey.set(g.indukKey, g));

  const primaryAssignedForGroup = new Set<string>();
  const usedIds = new Set<string>();

  return items.map((item, idx) => {
    const indukKey = normalizeJawatankuasaIndukKey(item.jawatankuasaInduk);
    const canonicalTitle = getCanonicalJawatankuasaIndukTitle(item.jawatankuasaInduk);
    const group = groupByKey.get(indukKey);

    const isPrimary = !primaryAssignedForGroup.has(indukKey);
    if (isPrimary) {
      primaryAssignedForGroup.add(indukKey);
    }

    let uniqueId = getMySGItemId(item, idx);
    if (usedIds.has(uniqueId)) {
      uniqueId = `${item.pillar || 'PENTADBIRAN'}_${idx + 1}_${(item.jawatanRasmi || item.kodMySG || 'Jawatan').replace(/\s+/g, ' ').trim()}`;
    }
    usedIds.add(uniqueId);

    return {
      ...item,
      id: uniqueId,
      jawatankuasaInduk: canonicalTitle,
      ahliList: isPrimary && group ? group.ahliList : [],
    };
  });
}

function isLikelyIslamicEducator(name: string): boolean {
  const upper = (name || '').toUpperCase();
  return /\b(USTAZ|USTAZAH|MUHAMMAD|FAHIM|NURUL|ZAIM|BINTI|BIN)\b/.test(upper);
}

function getLegacySavedAliasTarget(item: MySGJawatankuasaItem): string | null {
  const titleUpper = (item.jawatanRasmi || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (item.pillar === 'PENTADBIRAN') {
    if (titleUpper === 'PEGAWAI ASET ALIH KERAJAAN (JKPAK)') {
      return 'PENTADBIRAN__PEGAWAI ASET';
    }
    if (titleUpper === 'PEGAWAI PEMERIKSA & LEMBAGA PELUPUSAN ASET') {
      return 'PENTADBIRAN__PEGAWAI PEMERIKSA 1';
    }
    for (const dual of ASET_DUAL_SLOT_BASES) {
      if (titleUpper === dual.baseTitle.toUpperCase()) {
        return `PENTADBIRAN__${dual.baseTitle.toUpperCase()} 1`;
      }
    }
    if (titleUpper.includes('SIARAYA')) {
      return 'PENTADBIRAN__PENYELARAS SIARAYA (PA SYSTEM) & PERALATAN AUDIO VISUAL';
    }
    if (titleUpper.includes('FOTOGRAFI') || titleUpper.includes('MEDIA SOSIAL')) {
      return 'PENTADBIRAN__PENYELARAS FOTOGRAFI & MEDIA SOSIAL SEKOLAH';
    }
    if (titleUpper.includes('PERPUSTAKAAN') && !titleUpper.includes('NILAM')) {
      return 'PENTADBIRAN__PENYELARAS PERPUSTAKAAN';
    }
  }
  if (item.pillar === 'KURIKULUM') {
    if (
      titleUpper.includes('GURU PERPUSTAKAAN DAN MEDIA') ||
      (titleUpper.includes('PERPUSTAKAAN') && !titleUpper.includes('NILAM'))
    ) {
      return 'PENTADBIRAN__PENYELARAS PERPUSTAKAAN';
    }
    if (titleUpper.includes('MBMMBI') && titleUpper.includes('HIP')) {
      return 'KURIKULUM__PENYELARAS MBMMBI';
    }
    if (titleUpper === 'KETUA PANITIA PENDIDIKAN JASMANI & KESIHATAN (PJPK)') {
      return 'KURIKULUM__KETUA PANITIA PENDIDIKAN JASMANI & PENDIDIKAN KESIHATAN (PJPK) / SEGAK';
    }
    if (
      (titleUpper.includes('PAI') || titleUpper.includes('PENDIDIKAN ISLAM')) &&
      (titleUpper.includes('PM') || titleUpper.includes('PENDIDIKAN MORAL'))
    ) {
      return isLikelyIslamicEducator(item.assignedTeacherName || '')
        ? 'KURIKULUM__KETUA PANITIA PENDIDIKAN ISLAM (PAI)'
        : 'KURIKULUM__KETUA PANITIA PENDIDIKAN MORAL (PM)';
    }
    if (
      /PANITIA/i.test(`${titleUpper} ${item.jawatankuasaInduk || ''}`) &&
      !/SETIAUSAHA|PEPERIKSAAN|MBMMBI|\bHIP\b|\bDLP\b|KOAKADEMIK|PLC/i.test(titleUpper.replace(/&\s*PENYELARAS\s+HIP/i, ''))
    ) {
      for (const spec of KURIKULUM_PANITIA_MATCHERS) {
        if (spec.regex.test(titleUpper)) {
          const def = MYSG_DEFAULT_CATALOG.find((d) => d.id === spec.defaultId);
          if (def) {
            return `KURIKULUM__${def.jawatanRasmi.toUpperCase().trim()}`;
          }
        }
      }
    }
  }
  if (item.pillar === 'HEM') {
    if (titleUpper.includes('GURU BIMBINGAN') && titleUpper.includes('PENYAYANG')) {
      return 'HEM__GURU BIMBINGAN & KAUNSELING';
    }
  }
  if (item.pillar === 'KOKURIKULUM') {
    if (titleUpper === 'SETIAUSAHA KOKURIKULUM & PENYELARAS PAJSK') {
      return 'KOKURIKULUM__SETIAUSAHA KOKURIKULUM';
    }
    if (titleUpper === 'SETIAUSAHA SUKAN & PENYELARAS 1MURID 1SUKAN (1M1S)') {
      return 'KOKURIKULUM__SETIAUSAHA SUKAN & STOR SUKAN';
    }
    for (const grp of KOKO_PENYELARAS_SLOT_GROUPS) {
      const slotMatch = titleUpper.match(grp.slotRegex);
      if (slotMatch) {
        return `KOKURIKULUM__${`${grp.titlePrefix} ${slotMatch[1]}`.toUpperCase()}`;
      }
      if (
        grp.legacyRegex.test(titleUpper) &&
        !titleUpper.includes('KOAKADEMIK') &&
        !titleUpper.includes('SETIAUSAHA')
      ) {
        return `KOKURIKULUM__${`${grp.titlePrefix} 1`.toUpperCase()}`;
      }
    }
  }
  return null;
}

function reconcileCatalogRequirements(items: MySGJawatankuasaItem[]): MySGJawatankuasaItem[] {
  const defaultById = new Map<string, MySGJawatankuasaItem>();
  MYSG_DEFAULT_CATALOG.forEach((d, idx) => {
    defaultById.set(getMySGItemId(d, idx), d);
  });

  const makeCleanClone = (def: MySGJawatankuasaItem): MySGJawatankuasaItem => ({
    ...def,
    assignedTeacherId: '',
    assignedTeacherName: '',
    ahliList: [],
    catatan: '',
    customDueDate: '',
  });

  let working = items.map((it) => ({ ...it }));

  // 1. Reconcile Siaraya & Fotografi / Media Sosial split (2 independent JR posts)
  const siarayaDef = defaultById.get(
    'PENTADBIRAN_20_Penyelaras Siaraya (PA System) & Peralatan Audio Visual'
  );
  const fotografiDef = defaultById.get(
    'PENTADBIRAN_23_Penyelaras Fotografi & Media Sosial Sekolah'
  );

  // If a legacy combined item mentions both Siaraya and Fotografi/Media Sosial, split it in place
  const nextAfterSplit: MySGJawatankuasaItem[] = [];
  let insertedFotoFromSplit = false;
  for (const it of working) {
    const tUpper = (it.jawatanRasmi || '').toUpperCase();
    const isCombinedSiarayaFoto =
      it.pillar === 'PENTADBIRAN' &&
      tUpper.includes('SIARAYA') &&
      (tUpper.includes('FOTOGRAFI') || tUpper.includes('MEDIA SOSIAL'));
    if (isCombinedSiarayaFoto && siarayaDef) {
      nextAfterSplit.push({
        ...it,
        id: siarayaDef.id || it.id,
        kodMySG: siarayaDef.kodMySG,
        jawatankuasaInduk: siarayaDef.jawatankuasaInduk,
        jawatanRasmi: siarayaDef.jawatanRasmi,
        deskripsiTugas: siarayaDef.deskripsiTugas,
        skpmStandardRef: siarayaDef.skpmStandardRef,
      });
      if (
        fotografiDef &&
        !working.some(
          (other) =>
            other !== it &&
            other.pillar === 'PENTADBIRAN' &&
            /FOTOGRAFI|MEDIA\s+SOSIAL/i.test(other.jawatanRasmi || '')
        )
      ) {
        nextAfterSplit.push(makeCleanClone(fotografiDef));
        insertedFotoFromSplit = true;
      }
    } else {
      nextAfterSplit.push(it);
    }
  }
  working = nextAfterSplit;

  const hasSiaraya = working.some(
    (it) => it.pillar === 'PENTADBIRAN' && /SIARAYA/i.test(it.jawatanRasmi || '')
  );
  if (!hasSiaraya && siarayaDef) {
    const lastPentIdx = working.reduce(
      (last, it, idx) => (it.pillar === 'PENTADBIRAN' ? idx : last),
      -1
    );
    working.splice(lastPentIdx + 1, 0, makeCleanClone(siarayaDef));
  }

  const hasFotografi =
    insertedFotoFromSplit ||
    working.some(
      (it) =>
        it.pillar === 'PENTADBIRAN' &&
        !/SIARAYA/i.test(it.jawatanRasmi || '') &&
        /FOTOGRAFI|MEDIA\s+SOSIAL/i.test(it.jawatanRasmi || '')
    );
  if (!hasFotografi && fotografiDef) {
    const siarayaIdx = working.findIndex(
      (it) => it.pillar === 'PENTADBIRAN' && /SIARAYA/i.test(it.jawatanRasmi || '')
    );
    const lastPentIdx = working.reduce(
      (last, it, idx) => (it.pillar === 'PENTADBIRAN' ? idx : last),
      -1
    );
    const insertAt = siarayaIdx >= 0 ? siarayaIdx + 1 : lastPentIdx + 1;
    working.splice(insertAt, 0, makeCleanClone(fotografiDef));
  }

  // 2. Reconcile Perpustakaan (PENTADBIRAN, RINGAN/1m) & Program NILAM (KURIKULUM, SEDERHANA/2m) split
  const perpustakaanDef = defaultById.get('PENTADBIRAN_24_Penyelaras Perpustakaan');
  const nilamDef = defaultById.get('KURIKULUM_11_Penyelaras Program NILAM Sekolah');

  let pentPerpIdx = working.findIndex(
    (it) =>
      it.pillar === 'PENTADBIRAN' &&
      /PERPUSTAKAAN/i.test(it.jawatanRasmi || '')
  );
  if (pentPerpIdx === -1 && perpustakaanDef) {
    const lastPentIdx = working.reduce(
      (last, it, idx) => (it.pillar === 'PENTADBIRAN' ? idx : last),
      -1
    );
    working.splice(lastPentIdx + 1, 0, makeCleanClone(perpustakaanDef));
    pentPerpIdx = lastPentIdx + 1;
  } else if (pentPerpIdx >= 0 && perpustakaanDef) {
    working[pentPerpIdx] = {
      ...working[pentPerpIdx],
      jawatankuasaInduk: perpustakaanDef.jawatankuasaInduk,
      jawatanRasmi: perpustakaanDef.jawatanRasmi,
      tahapBeban: 'RINGAN',
      mataBeban: 1,
    };
  }

  // Migrate any legacy Kurikulum GPM / Perpustakaan item into PENTADBIRAN Penyelaras Perpustakaan without losing teacher records
  const afterPerpMigration: MySGJawatankuasaItem[] = [];
  for (let idx = 0; idx < working.length; idx++) {
    const it = working[idx];
    const tUpper = (it.jawatanRasmi || '').toUpperCase();
    const isLegacyKuriPerp =
      it.pillar === 'KURIKULUM' &&
      (tUpper.includes('GURU PERPUSTAKAAN') ||
        (tUpper.includes('PERPUSTAKAAN') && !tUpper.includes('NILAM')));
    if (isLegacyKuriPerp) {
      const legacyHasTeacher = Boolean(
        (it.assignedTeacherId || '').trim() || (it.assignedTeacherName || '').trim()
      );
      const targetPerp = pentPerpIdx >= 0 ? working[pentPerpIdx] : undefined;
      const targetHasTeacher = Boolean(
        targetPerp &&
          ((targetPerp.assignedTeacherId || '').trim() ||
            (targetPerp.assignedTeacherName || '').trim())
      );

      if (legacyHasTeacher && targetPerp && !targetHasTeacher) {
        working[pentPerpIdx] = {
          ...targetPerp,
          assignedTeacherId: it.assignedTeacherId || '',
          assignedTeacherName: it.assignedTeacherName || '',
          catatan: it.catatan || targetPerp.catatan || '',
          ahliList:
            Array.isArray(it.ahliList) && it.ahliList.length > 0
              ? [...it.ahliList]
              : targetPerp.ahliList || [],
        };
        // Also reflect migrated item in afterPerpMigration if already pushed
        const pushedIdx = afterPerpMigration.findIndex(
          (p) => p.pillar === 'PENTADBIRAN' && /PERPUSTAKAAN/i.test(p.jawatanRasmi || '')
        );
        if (pushedIdx >= 0) {
          afterPerpMigration[pushedIdx] = working[pentPerpIdx];
        }
        continue;
      }

      const sameTeacher =
        legacyHasTeacher &&
        targetHasTeacher &&
        ((it.assignedTeacherId && it.assignedTeacherId === targetPerp?.assignedTeacherId) ||
          (it.assignedTeacherName &&
            it.assignedTeacherName.toUpperCase() === targetPerp?.assignedTeacherName?.toUpperCase()));

      if (!legacyHasTeacher || sameTeacher) {
        continue;
      }
      // If a DIFFERENT teacher was assigned to legacy GPM, keep it rather than silently dropping a teacher record
      afterPerpMigration.push(it);
      continue;
    }
    afterPerpMigration.push(it);
  }
  working = afterPerpMigration;

  const hasNilam = working.some(
    (it) => it.pillar === 'KURIKULUM' && /\bNILAM\b/i.test(it.jawatanRasmi || '')
  );
  if (!hasNilam && nilamDef) {
    const firstKuriIdx = working.findIndex((it) => it.pillar === 'KURIKULUM');
    const lastKuriIdx = working.reduce(
      (last, it, idx) => (it.pillar === 'KURIKULUM' ? idx : last),
      -1
    );
    const insertAt = lastKuriIdx >= 0 ? lastKuriIdx + 1 : firstKuriIdx >= 0 ? firstKuriIdx : working.length;
    working.splice(insertAt, 0, makeCleanClone(nilamDef));
  }

  // 3. Reconcile Aset posts (12 JKPAK posts including Pegawai Stor & 2 slots each for Lembaga Pemeriksa Pelupusan, Pegawai Pendaftar, Pegawai Penerima, Pegawai Pemeriksa; never pre-filling any teacher names)
  const hasNewPegawaiAset = working.some(
    (it) =>
      it.pillar === 'PENTADBIRAN' &&
      it.jawatanRasmi.trim().toUpperCase() === 'PEGAWAI ASET'
  );
  const hasNewPegawaiPemeriksa1 = working.some(
    (it) =>
      it.pillar === 'PENTADBIRAN' &&
      it.jawatanRasmi.trim().toUpperCase() === 'PEGAWAI PEMERIKSA 1'
  );

  working = working.map((it) => {
    if (it.pillar !== 'PENTADBIRAN') return it;
    const upper = it.jawatanRasmi.trim().toUpperCase();
    if (upper === 'PEGAWAI ASET ALIH KERAJAAN (JKPAK)' && !hasNewPegawaiAset) {
      const def = defaultById.get('PENTADBIRAN_ASET_1_Pegawai Aset');
      if (def) {
        return {
          ...it,
          id: def.id || it.id,
          kodMySG: def.kodMySG,
          jawatankuasaInduk: def.jawatankuasaInduk,
          jawatanRasmi: def.jawatanRasmi,
          tahapBeban: def.tahapBeban,
          mataBeban: def.mataBeban,
          skpmStandardRef: def.skpmStandardRef,
          deskripsiTugas: def.deskripsiTugas,
        };
      }
    }
    if (upper === 'PEGAWAI PEMERIKSA & LEMBAGA PELUPUSAN ASET' && !hasNewPegawaiPemeriksa1) {
      const def = defaultById.get('PENTADBIRAN_ASET_7_1_Pegawai Pemeriksa 1');
      if (def) {
        return {
          ...it,
          id: def.id || it.id,
          kodMySG: def.kodMySG,
          jawatankuasaInduk: def.jawatankuasaInduk,
          jawatanRasmi: def.jawatanRasmi,
          tahapBeban: def.tahapBeban,
          mataBeban: def.mataBeban,
          skpmStandardRef: def.skpmStandardRef,
          deskripsiTugas: def.deskripsiTugas,
        };
      }
    }
    return it;
  });

  // Migrate single unnumbered Aset posts into dual-slot "... 1" preserving any saved teacher assignment
  for (const dual of ASET_DUAL_SLOT_BASES) {
    const baseUpper = dual.baseTitle.toUpperCase();
    const slot1Upper = `${baseUpper} 1`;
    const slot2Upper = `${baseUpper} 2`;
    const hasSlot1 = working.some(
      (it) => it.pillar === 'PENTADBIRAN' && it.jawatanRasmi.trim().toUpperCase() === slot1Upper
    );
    const hasSlot2 = working.some(
      (it) => it.pillar === 'PENTADBIRAN' && it.jawatanRasmi.trim().toUpperCase() === slot2Upper
    );
    const slot1Def = defaultById.get(dual.slot1Id);
    const slot2Def = defaultById.get(dual.slot2Id);

    const nextAfterAsetDual: MySGJawatankuasaItem[] = [];
    let promotedSlot1 = hasSlot1;
    let promotedSlot2 = hasSlot2;

    for (const it of working) {
      if (it.pillar === 'PENTADBIRAN' && it.jawatanRasmi.trim().toUpperCase() === baseUpper) {
        const hasTeacher = Boolean(
          (it.assignedTeacherId || '').trim() || (it.assignedTeacherName || '').trim()
        );
        if (!promotedSlot1 && slot1Def) {
          promotedSlot1 = true;
          nextAfterAsetDual.push({
            ...it,
            id: slot1Def.id || it.id,
            kodMySG: slot1Def.kodMySG,
            jawatankuasaInduk: slot1Def.jawatankuasaInduk,
            jawatanRasmi: slot1Def.jawatanRasmi,
            tahapBeban: slot1Def.tahapBeban,
            mataBeban: slot1Def.mataBeban,
            skpmStandardRef: slot1Def.skpmStandardRef,
            deskripsiTugas: slot1Def.deskripsiTugas,
          });
        } else if (hasTeacher && !promotedSlot2 && slot2Def) {
          promotedSlot2 = true;
          nextAfterAsetDual.push({
            ...it,
            id: slot2Def.id || it.id,
            kodMySG: slot2Def.kodMySG,
            jawatankuasaInduk: slot2Def.jawatankuasaInduk,
            jawatanRasmi: slot2Def.jawatanRasmi,
            tahapBeban: slot2Def.tahapBeban,
            mataBeban: slot2Def.mataBeban,
            skpmStandardRef: slot2Def.skpmStandardRef,
            deskripsiTugas: slot2Def.deskripsiTugas,
          });
        } else if (!hasTeacher) {
          // Drop empty unnumbered placeholder once slot 1 already exists
          continue;
        } else {
          // Preserve if both slot 1 & slot 2 somehow already existed with different teachers
          nextAfterAsetDual.push(it);
        }
        continue;
      }
      nextAfterAsetDual.push(it);
    }
    working = nextAfterAsetDual;
  }

  const asetDefs = MYSG_DEFAULT_CATALOG.filter((d) =>
    ASET_CANONICAL_TITLES.includes(d.jawatanRasmi as (typeof ASET_CANONICAL_TITLES)[number])
  );
  for (const asetDef of asetDefs) {
    const exists = working.some(
      (it) =>
        it.pillar === 'PENTADBIRAN' &&
        it.jawatanRasmi.trim().toUpperCase() === asetDef.jawatanRasmi.toUpperCase()
    );
    if (!exists) {
      const targetUpper = asetDef.jawatanRasmi.trim().toUpperCase();
      let anchorIdx = -1;
      if (targetUpper.endsWith(' 2')) {
        const slot1Upper = targetUpper.slice(0, -2) + ' 1';
        anchorIdx = working.findIndex(
          (it) =>
            it.pillar === 'PENTADBIRAN' &&
            it.jawatanRasmi.trim().toUpperCase() === slot1Upper
        );
      } else if (targetUpper === 'PEGAWAI STOR') {
        anchorIdx = working.findIndex(
          (it) =>
            it.pillar === 'PENTADBIRAN' &&
            it.jawatanRasmi.trim().toUpperCase() === 'PEMBANTU PEGAWAI ASET'
        );
      }

      const lastAsetIdx = working.reduce(
        (last, it, idx) =>
          it.pillar === 'PENTADBIRAN' &&
          (ASET_CANONICAL_TITLES.some(
            (t) => t.toUpperCase() === it.jawatanRasmi.trim().toUpperCase()
          ) ||
            it.jawatankuasaInduk.toUpperCase().includes('JKPAK'))
            ? idx
            : last,
        -1
      );
      const firstPentIdx = working.findIndex((it) => it.pillar === 'PENTADBIRAN');
      const insertAt =
        anchorIdx >= 0
          ? anchorIdx + 1
          : lastAsetIdx >= 0
          ? lastAsetIdx + 1
          : firstPentIdx >= 0
          ? firstPentIdx
          : 0;
      working.splice(insertAt, 0, makeCleanClone(asetDef));
    }
  }

  // 4. Reconcile Kurikulum Ketua Panitia: split PAI & PM, canonicalize all 12 single-subject Panitia JR posts under JK Panitia Mata Pelajaran, & ensure all 12 exist
  const paiDef = defaultById.get('KURIKULUM_27_Ketua Panitia Pendidikan Islam (PAI)');
  const pmDef = defaultById.get('KURIKULUM_28_Ketua Panitia Pendidikan Moral (PM)');

  const hasSeparatePai = working.some(
    (it) =>
      it.pillar === 'KURIKULUM' &&
      /PANITIA/i.test(`${it.jawatanRasmi} ${it.jawatankuasaInduk}`) &&
      /\bPAI\b|PENDIDIKAN\s+ISLAM/i.test(it.jawatanRasmi || '') &&
      !/\bPM\b|PENDIDIKAN\s+MORAL/i.test(it.jawatanRasmi || '')
  );
  const hasSeparatePm = working.some(
    (it) =>
      it.pillar === 'KURIKULUM' &&
      /PANITIA/i.test(`${it.jawatanRasmi} ${it.jawatankuasaInduk}`) &&
      /\bPM\b|PENDIDIKAN\s+MORAL/i.test(it.jawatanRasmi || '') &&
      !/\bPAI\b|PENDIDIKAN\s+ISLAM/i.test(it.jawatanRasmi || '')
  );

  const afterPanitiaSplit: MySGJawatankuasaItem[] = [];
  for (const it of working) {
    const upper = (it.jawatanRasmi || '').trim().toUpperCase();
    const isCombinedPaiPm =
      it.pillar === 'KURIKULUM' &&
      /PANITIA/i.test(`${it.jawatanRasmi} ${it.jawatankuasaInduk}`) &&
      /\bPAI\b|PENDIDIKAN\s+ISLAM/i.test(upper) &&
      /\bPM\b|PENDIDIKAN\s+MORAL/i.test(upper);

    if (isCombinedPaiPm && paiDef && pmDef) {
      const hasAssigned = Boolean(
        (it.assignedTeacherId || '').trim() || (it.assignedTeacherName || '').trim()
      );
      const assignToPai = hasAssigned && isLikelyIslamicEducator(it.assignedTeacherName || '');

      if (!hasSeparatePai) {
        afterPanitiaSplit.push(
          assignToPai
            ? {
                ...it,
                id: paiDef.id || it.id,
                kodMySG: paiDef.kodMySG,
                jawatankuasaInduk: paiDef.jawatankuasaInduk,
                jawatanRasmi: paiDef.jawatanRasmi,
                skpmBucket: paiDef.skpmBucket,
                skpmStandardRef: paiDef.skpmStandardRef,
                deskripsiTugas: paiDef.deskripsiTugas,
              }
            : makeCleanClone(paiDef)
        );
      }
      if (!hasSeparatePm) {
        afterPanitiaSplit.push(
          hasAssigned && !assignToPai
            ? {
                ...it,
                id: pmDef.id || it.id,
                kodMySG: pmDef.kodMySG,
                jawatankuasaInduk: pmDef.jawatankuasaInduk,
                jawatanRasmi: pmDef.jawatanRasmi,
                skpmBucket: pmDef.skpmBucket,
                skpmStandardRef: pmDef.skpmStandardRef,
                deskripsiTugas: pmDef.deskripsiTugas,
              }
            : makeCleanClone(pmDef)
        );
      }
      continue;
    }

    afterPanitiaSplit.push(it);
  }
  working = afterPanitiaSplit;

  const isPanitiaRoleCandidate = (it: MySGJawatankuasaItem): boolean => {
    const titleUpper = (it.jawatanRasmi || '').trim().toUpperCase();
    const kodUpper = (it.kodMySG || '').trim().toUpperCase();
    if (it.pillar === 'KOKURIKULUM' || /KOAKADEMIK/i.test(titleUpper)) return false;
    if (/SETIAUSAHA\s+(KURIKULUM|PEPERIKSAAN)|PENYELARAS\s+(PLC|MBMMBI|TRANSISI|NILAM|PBD|TMK)/i.test(titleUpper)) {
      return false;
    }
    if (/^PENYELARAS\s+PROGRAM\s+HIP/i.test(titleUpper)) return false;
    return (
      /\bKETUA\s+PANITIA\b|^PANITIA\b/i.test(titleUpper) ||
      kodUpper.startsWith('PM01') ||
      kodUpper.startsWith('JKPB05-') ||
      (it.pillar === 'KURIKULUM' && /PANITIA/i.test(`${it.jawatanRasmi} ${it.jawatankuasaInduk}`))
    );
  };

  for (const panitiaSpec of KURIKULUM_PANITIA_MATCHERS) {
    const def = defaultById.get(panitiaSpec.defaultId);
    if (!def) continue;

    const matchingIndices: number[] = [];
    working.forEach((it, idx) => {
      if (!isPanitiaRoleCandidate(it)) return;
      const titleForMatch = (it.jawatanRasmi || '')
        .replace(/&\s*PENYELARAS\s+(HIP|SEGAK|TASMIK)/gi, '')
        .trim();
      const matchedSpecs = KURIKULUM_PANITIA_MATCHERS.filter((m) =>
        m.regex.test(titleForMatch)
      );
      if (matchedSpecs.length === 1 && matchedSpecs[0].defaultId === panitiaSpec.defaultId) {
        matchingIndices.push(idx);
      }
    });

    if (matchingIndices.length > 0) {
      // Pick the primary record (prefer one with an assigned teacher, else exact canonical title match, else first)
      const primaryIdx =
        matchingIndices.find((idx) =>
          Boolean(
            (working[idx].assignedTeacherId || '').trim() ||
              (working[idx].assignedTeacherName || '').trim()
          )
        ) ??
        matchingIndices.find(
          (idx) =>
            working[idx].jawatanRasmi.trim().toUpperCase() ===
            def.jawatanRasmi.trim().toUpperCase()
        ) ??
        matchingIndices[0];

      const primary = working[primaryIdx];
      const mergedAhli: MySGAhliItem[] = [...(primary.ahliList || [])];
      const dropIndices = new Set<number>();

      matchingIndices.forEach((idx) => {
        if (idx === primaryIdx) return;
        const dup = working[idx];
        const dupHasTeacher = Boolean(
          (dup.assignedTeacherId || '').trim() || (dup.assignedTeacherName || '').trim()
        );
        if (!dupHasTeacher) {
          if (Array.isArray(dup.ahliList) && dup.ahliList.length > 0) {
            mergedAhli.push(...dup.ahliList);
          }
          dropIndices.add(idx);
        } else {
          // Preserve extra assigned teacher if somehow different, still canonicalize metadata
          working[idx] = {
            ...dup,
            pillar: 'KURIKULUM',
            kodMySG: def.kodMySG,
            jawatankuasaInduk: def.jawatankuasaInduk,
            jawatanRasmi: def.jawatanRasmi,
            skpmBucket: def.skpmBucket,
            skpmStandardRef: def.skpmStandardRef,
            deskripsiTugas: def.deskripsiTugas,
          };
        }
      });

      working[primaryIdx] = {
        ...primary,
        id: def.id || primary.id,
        pillar: 'KURIKULUM',
        kodMySG: def.kodMySG,
        jawatankuasaInduk: def.jawatankuasaInduk,
        jawatanRasmi: def.jawatanRasmi,
        tahapBeban: primary.tahapBeban || def.tahapBeban,
        mataBeban: Number(primary.mataBeban) || def.mataBeban,
        skpmBucket: def.skpmBucket,
        skpmStandardRef: def.skpmStandardRef,
        deskripsiTugas: def.deskripsiTugas,
        ahliList: mergedAhli,
      };

      if (dropIndices.size > 0) {
        working = working.filter((_, idx) => !dropIndices.has(idx));
      }
    } else {
      const lastPanitiaIdx = working.reduce(
        (last, it, idx) =>
          it.pillar === 'KURIKULUM' &&
          `${it.jawatanRasmi} ${it.jawatankuasaInduk}`.toUpperCase().includes('PANITIA')
            ? idx
            : last,
        -1
      );
      const lastKuriIdx = working.reduce(
        (last, it, idx) => (it.pillar === 'KURIKULUM' ? idx : last),
        -1
      );
      const insertAt =
        lastPanitiaIdx >= 0
          ? lastPanitiaIdx + 1
          : lastKuriIdx >= 0
          ? lastKuriIdx + 1
          : working.length;
      working.splice(insertAt, 0, makeCleanClone(def));
    }
  }

  // 5. Reconcile Missing School Org-Chart Independent Posts & Combined Splits (MBMMBI/HIP, Guru Penyayang/Bimbingan)
  const mbmmbiDef = defaultById.get('KURIKULUM_16_Penyelaras MBMMBI');
  const hipDlpDef = defaultById.get('KURIKULUM_16B_Penyelaras Program HIP / DLP');
  const bimbinganDef = defaultById.get('HEM_10_Guru Bimbingan & Kaunseling');
  const penyayangDef = defaultById.get('HEM_10B_Penyelaras Amalan Guru Penyayang');

  const hasMbmmbiOnly = working.some(
    (it) =>
      it.pillar === 'KURIKULUM' &&
      /MBMMBI/i.test(it.jawatanRasmi || '') &&
      !/\bHIP\b|HIGHLY\s+IMMERSIVE/i.test(it.jawatanRasmi || '')
  );
  const hasHipDlp = working.some(
    (it) =>
      it.pillar === 'KURIKULUM' &&
      (/\bHIP\b|HIGHLY\s+IMMERSIVE|\bDLP\b/i.test(it.jawatanRasmi || '')) &&
      !/MBMMBI/i.test(it.jawatanRasmi || '')
  );
  const hasBimbinganOnly = working.some(
    (it) =>
      it.pillar === 'HEM' &&
      /GURU\s+BIMBINGAN/i.test(it.jawatanRasmi || '') &&
      !/PENYAYANG/i.test(it.jawatanRasmi || '')
  );
  const hasPenyayangOnly = working.some(
    (it) =>
      it.pillar === 'HEM' &&
      /PENYAYANG/i.test(it.jawatanRasmi || '') &&
      !/GURU\s+BIMBINGAN/i.test(it.jawatanRasmi || '')
  );

  const afterOrgSplits: MySGJawatankuasaItem[] = [];
  for (const it of working) {
    const upper = (it.jawatanRasmi || '').toUpperCase();
    // Split combined MBMMBI & HIP
    if (
      it.pillar === 'KURIKULUM' &&
      upper.includes('MBMMBI') &&
      (upper.includes('HIP') || upper.includes('HIGHLY IMMERSIVE')) &&
      mbmmbiDef &&
      hipDlpDef
    ) {
      if (!hasMbmmbiOnly) {
        afterOrgSplits.push({
          ...it,
          id: mbmmbiDef.id || it.id,
          jawatankuasaInduk: mbmmbiDef.jawatankuasaInduk,
          jawatanRasmi: mbmmbiDef.jawatanRasmi,
          skpmStandardRef: mbmmbiDef.skpmStandardRef,
          deskripsiTugas: mbmmbiDef.deskripsiTugas,
        });
      }
      if (!hasHipDlp) {
        afterOrgSplits.push(makeCleanClone(hipDlpDef));
      }
      continue;
    }

    // Split combined Guru Bimbingan & Penyelaras Amalan Guru Penyayang
    if (
      it.pillar === 'HEM' &&
      upper.includes('GURU BIMBINGAN') &&
      upper.includes('PENYAYANG') &&
      bimbinganDef &&
      penyayangDef
    ) {
      if (!hasBimbinganOnly) {
        afterOrgSplits.push({
          ...it,
          id: bimbinganDef.id || it.id,
          kodMySG: bimbinganDef.kodMySG,
          jawatankuasaInduk: bimbinganDef.jawatankuasaInduk,
          jawatanRasmi: bimbinganDef.jawatanRasmi,
          skpmStandardRef: bimbinganDef.skpmStandardRef,
          deskripsiTugas: bimbinganDef.deskripsiTugas,
        });
      }
      if (!hasPenyayangOnly) {
        afterOrgSplits.push(makeCleanClone(penyayangDef));
      }
      continue;
    }

    afterOrgSplits.push(it);
  }
  working = afterOrgSplits;

  // Upgrade legacy Setiausaha Kokurikulum & PAJSK -> Setiausaha Kokurikulum, Setiausaha Sukan & 1M1S -> Setiausaha Sukan & Stor Sukan (preserving assigned teachers!)
  const suKokoDef = defaultById.get('KOKURIKULUM_1_Setiausaha Kokurikulum');
  const suSukanDef = defaultById.get('KOKURIKULUM_2_Setiausaha Sukan & Stor Sukan');
  const hasSuKokoCanonical = working.some(
    (it) =>
      it.pillar === 'KOKURIKULUM' &&
      it.jawatanRasmi.trim().toUpperCase() === 'SETIAUSAHA KOKURIKULUM'
  );
  const hasSuSukanCanonical = working.some(
    (it) =>
      it.pillar === 'KOKURIKULUM' &&
      it.jawatanRasmi.trim().toUpperCase() === 'SETIAUSAHA SUKAN & STOR SUKAN'
  );

  working = working.map((it) => {
    if (it.pillar !== 'KOKURIKULUM') return it;
    const u = it.jawatanRasmi.trim().toUpperCase();
    if (
      !hasSuKokoCanonical &&
      suKokoDef &&
      u === 'SETIAUSAHA KOKURIKULUM & PENYELARAS PAJSK'
    ) {
      return {
        ...it,
        id: suKokoDef.id || it.id,
        jawatanRasmi: suKokoDef.jawatanRasmi,
        skpmStandardRef: suKokoDef.skpmStandardRef,
        deskripsiTugas: suKokoDef.deskripsiTugas,
      };
    }
    if (
      !hasSuSukanCanonical &&
      suSukanDef &&
      u === 'SETIAUSAHA SUKAN & PENYELARAS 1MURID 1SUKAN (1M1S)'
    ) {
      return {
        ...it,
        id: suSukanDef.id || it.id,
        jawatanRasmi: suSukanDef.jawatanRasmi,
        skpmStandardRef: suSukanDef.skpmStandardRef,
        deskripsiTugas: suSukanDef.deskripsiTugas,
      };
    }
    return it;
  });

  // Ensure all required org-chart additions & broad Kokurikulum core posts exist if missing
  const requiredOrgChartPosts: Array<{
    defaultId: string;
    pillar: MySGPillar;
    matchRegex: RegExp;
  }> = [
    {
      defaultId: 'PENTADBIRAN_25_Setiausaha Dialog Prestasi',
      pillar: 'PENTADBIRAN',
      matchRegex: /DIALOG\s+PRESTASI/i,
    },
    {
      defaultId: 'PENTADBIRAN_26_Pembantu Prasekolah (PPM)',
      pillar: 'PENTADBIRAN',
      matchRegex: /PEMBANTU\s+PRASEKOLAH|\bPPM\b/i,
    },
    {
      defaultId: 'KURIKULUM_16_Penyelaras MBMMBI',
      pillar: 'KURIKULUM',
      matchRegex: /PENYELARAS\s+MBMMBI/i,
    },
    {
      defaultId: 'KURIKULUM_16B_Penyelaras Program HIP / DLP',
      pillar: 'KURIKULUM',
      matchRegex: /\bHIP\b|\bDLP\b|HIGHLY\s+IMMERSIVE/i,
    },
    {
      defaultId: 'KURIKULUM_16C_Penyelaras TMK / Teknologi Digital',
      pillar: 'KURIKULUM',
      matchRegex: /\bTMK\b|TEKNOLOGI\s+DIGITAL/i,
    },
    {
      defaultId: 'HEM_2B_Penyelaras Aduan & Disiplin Murid',
      pillar: 'HEM',
      matchRegex: /ADUAN.*DISIPLIN|PENYELARAS\s+ADUAN/i,
    },
    {
      defaultId: 'HEM_10_Guru Bimbingan & Kaunseling',
      pillar: 'HEM',
      matchRegex: /GURU\s+BIMBINGAN/i,
    },
    {
      defaultId: 'HEM_10B_Penyelaras Amalan Guru Penyayang',
      pillar: 'HEM',
      matchRegex: /AMALAN\s+GURU\s+PENYAYANG|GURU\s+PENYAYANG/i,
    },
    {
      defaultId: 'HEM_10C_Penyelaras Program Mentor-Mentee',
      pillar: 'HEM',
      matchRegex: /MENTOR[\s-]*MENTEE/i,
    },
    {
      defaultId: 'HEM_9_Penyelaras Skim Pinjaman Buku Teks (SPBT / BOSS)',
      pillar: 'HEM',
      matchRegex: /\bSPBT\b|BUKU\s+TEKS/i,
    },
    {
      defaultId: 'KOKURIKULUM_1_Setiausaha Kokurikulum',
      pillar: 'KOKURIKULUM',
      matchRegex: /^SETIAUSAHA\s+KOKURIKULUM/i,
    },
    {
      defaultId: 'KOKURIKULUM_2_Setiausaha Sukan & Stor Sukan',
      pillar: 'KOKURIKULUM',
      matchRegex: /^SETIAUSAHA\s+SUKAN/i,
    },
    {
      defaultId: 'KOKURIKULUM_15_Penyelaras Data Pentaksiran PAJSK',
      pillar: 'KOKURIKULUM',
      matchRegex: /DATA\s+PENTAKSIRAN\s+PAJSK|PENYELARAS.*\bPAJSK\b/i,
    },
    {
      defaultId: 'KOKURIKULUM_3_Guru Penasihat Unit Kokurikulum',
      pillar: 'KOKURIKULUM',
      matchRegex: /GURU\s+PENASIHAT\s+UNIT\s+KOKURIKULUM/i,
    },
    {
      defaultId: 'KOKURIKULUM_4_Penyelaras RIMUP & Lawatan',
      pillar: 'KOKURIKULUM',
      matchRegex: /RIMUP\s*(?:&|DAN)\s*LAWATAN/i,
    },
    {
      defaultId: 'KOKURIKULUM_5_Ketua Rumah Sukan',
      pillar: 'KOKURIKULUM',
      matchRegex: /KETUA\s+RUMAH\s+SUKAN/i,
    },
    {
      defaultId: 'KOKURIKULUM_12_Penyelaras Pembangunan Bakat & Jurulatih Pasukan Sekolah',
      pillar: 'KOKURIKULUM',
      matchRegex: /PEMBANGUNAN\s+BAKAT|JURULATIH\s+PASUKAN/i,
    },
    {
      defaultId: 'KOKURIKULUM_13_Penyelaras Kejohanan Sukan Tahunan & Merentas Desa',
      pillar: 'KOKURIKULUM',
      matchRegex: /KEJOHANAN\s+SUKAN\s+TAHUNAN|MERENTAS\s+DESA/i,
    },
    {
      defaultId: 'KOKURIKULUM_14_Penyelaras PALS (Program Alam Sekitar)',
      pillar: 'KOKURIKULUM',
      matchRegex: /\bPALS\b|ALAM\s+SEKITAR/i,
    },
  ];

  for (const spec of requiredOrgChartPosts) {
    const def = defaultById.get(spec.defaultId);
    if (!def) continue;
    const exists = working.some(
      (it) => it.pillar === spec.pillar && spec.matchRegex.test(it.jawatanRasmi || '')
    );
    if (!exists) {
      const lastPillarIdx = working.reduce(
        (last, it, idx) => (it.pillar === spec.pillar ? idx : last),
        -1
      );
      const insertAt = lastPillarIdx >= 0 ? lastPillarIdx + 1 : working.length;
      working.splice(insertAt, 0, makeCleanClone(def));
    }
  }

  // 6. Reconcile Kokurikulum Penyelaras (3 main categories × 6 independent equal-score RINGAN/1m slots = 18 posts)
  for (const grp of KOKO_PENYELARAS_SLOT_GROUPS) {
    const hasSlotOne = working.some(
      (it) =>
        it.pillar === 'KOKURIKULUM' &&
        grp.slotRegex.test((it.jawatanRasmi || '').trim()) &&
        (it.jawatanRasmi || '').trim().match(grp.slotRegex)?.[1] === '1'
    );

    const upgradedList: MySGJawatankuasaItem[] = [];
    let promotedLegacy = false;

    for (const it of working) {
      if (it.pillar !== 'KOKURIKULUM') {
        upgradedList.push(it);
        continue;
      }
      const titleTrim = (it.jawatanRasmi || '').trim();
      const slotMatch = titleTrim.match(grp.slotRegex);
      if (slotMatch) {
        const slotNum = slotMatch[1];
        const targetTitle = `${grp.titlePrefix} ${slotNum}`;
        const slotDef = defaultById.get(`${grp.idPrefix}_${slotNum}_${targetTitle}`);
        upgradedList.push({
          ...it,
          id: slotDef?.id || `${grp.idPrefix}_${slotNum}_${targetTitle}`,
          kodMySG: slotDef?.kodMySG || grp.kodMySG,
          jawatankuasaInduk: grp.jawatankuasaInduk,
          jawatanRasmi: targetTitle,
          tahapBeban: 'RINGAN',
          mataBeban: 1,
          isOptionalSlot: true,
        });
        continue;
      }

      const isLegacyCombined =
        grp.legacyRegex.test(titleTrim) &&
        !/KOAKADEMIK/i.test(titleTrim) &&
        !/SETIAUSAHA/i.test(titleTrim) &&
        !/\s([7-9]|\d{2,})$/.test(titleTrim) &&
        !it.kokoUnitName;

      if (isLegacyCombined) {
        if (!hasSlotOne && !promotedLegacy) {
          promotedLegacy = true;
          const slot1Def = defaultById.get(
            `${grp.idPrefix}_1_${grp.titlePrefix} 1`
          );
          upgradedList.push({
            ...it,
            id: slot1Def?.id || `${grp.idPrefix}_1_${grp.titlePrefix} 1`,
            kodMySG: slot1Def?.kodMySG || grp.kodMySG,
            jawatankuasaInduk: grp.jawatankuasaInduk,
            jawatanRasmi: `${grp.titlePrefix} 1`,
            tahapBeban: 'RINGAN',
            mataBeban: 1,
            skpmStandardRef: slot1Def?.skpmStandardRef || it.skpmStandardRef,
            deskripsiTugas: slot1Def?.deskripsiTugas || it.deskripsiTugas,
            isOptionalSlot: true,
          });
        }
        // Drop redundant legacy combined placeholder after promoting/matching slot 1
        continue;
      }

      upgradedList.push(it);
    }
    working = upgradedList;

    // Ensure all 6 slots (1..6) exist in order with identical score (RINGAN / 1m) and optional flag
    for (let slot = 1; slot <= 6; slot++) {
      const targetTitle = `${grp.titlePrefix} ${slot}`;
      const existingIdx = working.findIndex(
        (it) =>
          it.pillar === 'KOKURIKULUM' &&
          it.jawatanRasmi.trim().toUpperCase() === targetTitle.toUpperCase()
      );
      if (existingIdx === -1) {
        const slotDef = defaultById.get(`${grp.idPrefix}_${slot}_${targetTitle}`);
        const newSlotItem: MySGJawatankuasaItem = slotDef
          ? makeCleanClone(slotDef)
          : {
              id: `${grp.idPrefix}_${slot}_${targetTitle}`,
              kodMySG: grp.kodMySG,
              pillar: 'KOKURIKULUM',
              jawatankuasaInduk: grp.jawatankuasaInduk,
              jawatanRasmi: targetTitle,
              tahapBeban: 'RINGAN',
              mataBeban: 1,
              skpmBucket: 'Std 3.2',
              skpmStandardRef: `SKPM Std 3.2 — ${grp.jawatankuasaInduk}`,
              deskripsiTugas: '',
              assignedTeacherId: '',
              assignedTeacherName: '',
              ahliList: [],
              isOptionalSlot: true,
            };

        const prevSlotTitle = `${grp.titlePrefix} ${slot - 1}`.toUpperCase();
        const prevIdx =
          slot > 1
            ? working.findIndex(
                (it) =>
                  it.pillar === 'KOKURIKULUM' &&
                  it.jawatanRasmi.trim().toUpperCase() === prevSlotTitle
              )
            : -1;
        const lastSameCatIdx = working.reduce(
          (last, it, idx) =>
            it.pillar === 'KOKURIKULUM' && grp.slotRegex.test(it.jawatanRasmi.trim()) ? idx : last,
          -1
        );
        const firstKokoIdx = working.findIndex((it) => it.pillar === 'KOKURIKULUM');
        const suSukanIdx = working.findIndex(
          (it) =>
            it.pillar === 'KOKURIKULUM' &&
            /SETIAUSAHA\s+SUKAN/i.test(it.jawatanRasmi || '')
        );
        const insertAt =
          prevIdx >= 0
            ? prevIdx + 1
            : lastSameCatIdx >= 0
            ? lastSameCatIdx + 1
            : suSukanIdx >= 0
            ? suSukanIdx + 1
            : firstKokoIdx >= 0
            ? firstKokoIdx
            : working.length;
        working.splice(insertAt, 0, newSlotItem);
      }
    }
  }

  return working;
}

export function mergeMySGCatalogWithSaved(
  savedList?: MySGJawatankuasaItem[] | null
): MySGJawatankuasaItem[] {
  if (!Array.isArray(savedList) || savedList.length === 0) {
    return normalizeMySGItemsJKAhli(
      MYSG_DEFAULT_CATALOG.map((item, idx) => ({
        ...item,
        id: getMySGItemId(item, idx),
        assignedTeacherId: '',
        assignedTeacherName: '',
        ahliList: item.ahliList ? [...item.ahliList] : [],
      }))
    );
  }

  // When a saved catalog exists, preserve every item by its unique id/row and NEVER collapse items sharing the same Kod MySG.
  const defaultByComposite = new Map<string, MySGJawatankuasaItem>();
  MYSG_DEFAULT_CATALOG.forEach((d) => {
    const key = `${d.pillar}__${d.jawatanRasmi.toUpperCase().trim()}`;
    defaultByComposite.set(key, d);
  });

  const normalizedSaved: MySGJawatankuasaItem[] = savedList
    .filter((s) => s && (s.kodMySG || s.jawatanRasmi))
    .map((s, idx) => {
      const compKey = `${s.pillar || ''}__${(s.jawatanRasmi || '').toUpperCase().trim()}`;
      const def = defaultByComposite.get(compKey);
      const tahap: MySGTahapBeban =
        s.tahapBeban === 'BERAT' || s.tahapBeban === 'SEDERHANA' || s.tahapBeban === 'RINGAN'
          ? s.tahapBeban
          : def?.tahapBeban || 'SEDERHANA';
      const mata =
        Number(s.mataBeban) ||
        (tahap === 'BERAT' ? 3 : tahap === 'SEDERHANA' ? 2 : 1);
      const pillar: MySGPillar =
        s.pillar === 'PENTADBIRAN' ||
        s.pillar === 'KURIKULUM' ||
        s.pillar === 'HEM' ||
        s.pillar === 'KOKURIKULUM'
          ? s.pillar
          : def?.pillar || 'PENTADBIRAN';
      const skpmBucket: MySGSkpmBucket =
        s.skpmBucket ||
        def?.skpmBucket ||
        (pillar === 'PENTADBIRAN'
          ? 'Std 1 & 2'
          : pillar === 'KURIKULUM'
          ? 'Std 3.1'
          : pillar === 'HEM'
          ? 'Std 3.3'
          : 'Std 3.2');

      const cleanAhli: MySGAhliItem[] = Array.isArray(s.ahliList)
        ? s.ahliList
            .filter((a) => a && (a.teacherId || a.teacherName))
            .map((a) => ({
              teacherId: String(a.teacherId || '').trim(),
              teacherName: String(a.teacherName || '').trim().toUpperCase(),
            }))
        : [];

      const rawInduk = s.jawatankuasaInduk || def?.jawatankuasaInduk || 'Jawatankuasa Sekolah';
      const cleanJawatan = (s.jawatanRasmi || def?.jawatanRasmi || 'Penyelaras')
        .replace(/\s+/g, ' ')
        .trim();
      const uniqueId =
        s.id && s.id.trim()
          ? s.id.trim()
          : `${pillar}_${idx + 1}_${cleanJawatan}`;

      const itemObj: MySGJawatankuasaItem = {
        id: uniqueId,
        kodMySG: (s.kodMySG || `JK-${idx + 1}`).trim(),
        pillar,
        jawatankuasaInduk: getCanonicalJawatankuasaIndukTitle(rawInduk),
        jawatanRasmi: cleanJawatan,
        tahapBeban: tahap,
        mataBeban: mata,
        skpmBucket,
        skpmStandardRef:
          s.skpmStandardRef || def?.skpmStandardRef || `SKPM ${skpmBucket} — ${rawInduk}`,
        deskripsiTugas: s.deskripsiTugas || def?.deskripsiTugas || '',
        catatan: s.catatan || '',
        assignedTeacherId: s.assignedTeacherId || '',
        assignedTeacherName: s.assignedTeacherName || '',
        ahliList: cleanAhli,
        customDueDate: s.customDueDate || '',
      };

      if (s.isOptionalSlot || def?.isOptionalSlot || isOptionalMySGSlot(itemObj)) {
        itemObj.isOptionalSlot = true;
      }
      if (s.kokoUnitName) itemObj.kokoUnitName = String(s.kokoUnitName).trim();
      if (s.kokoGroupId) itemObj.kokoGroupId = String(s.kokoGroupId).trim();
      if (s.kokoCategory) itemObj.kokoCategory = s.kokoCategory;
      if (Array.isArray(s.kokoSyncedAhliKeys) && s.kokoSyncedAhliKeys.length > 0) {
        itemObj.kokoSyncedAhliKeys = s.kokoSyncedAhliKeys.map((k) => String(k).trim()).filter(Boolean);
      }
      if (Array.isArray(s.kokoPenasihatBersama)) {
        const ketuaId = String(itemObj.assignedTeacherId || '').trim();
        const ketuaName = String(itemObj.assignedTeacherName || '').trim().toUpperCase();
        const seenCo = new Set<string>();
        itemObj.kokoPenasihatBersama = s.kokoPenasihatBersama
          .filter((a) => a && (a.teacherId || a.teacherName))
          .map((a) => ({
            teacherId: String(a.teacherId || '').trim(),
            teacherName: String(a.teacherName || '').trim().toUpperCase(),
          }))
          .filter((a) => {
            if (!a.teacherName && !a.teacherId) return false;
            if ((ketuaId && a.teacherId === ketuaId) || (ketuaName && a.teacherName === ketuaName)) {
              return false;
            }
            const key = a.teacherName || a.teacherId;
            if (seenCo.has(key)) return false;
            seenCo.add(key);
            return true;
          });
      }
      return itemObj;
    });

  // If a legacy partial catalog (<= 45 items, e.g. from older 26/40/43-item deduplicated version)
  // was saved in Firestore, upgrade it cleanly to the full MYSG_DEFAULT_CATALOG while preserving all existing teacher, AJK, and custom items.
  if (normalizedSaved.length > 0 && normalizedSaved.length <= 45) {
    const savedById = new Map<string, MySGJawatankuasaItem>();
    const savedByComposite = new Map<string, MySGJawatankuasaItem>();
    const savedByAlias = new Map<string, MySGJawatankuasaItem>();
    const savedByKodQueue = new Map<string, MySGJawatankuasaItem[]>();

    normalizedSaved.forEach((item, idx) => {
      savedById.set(getMySGItemId(item, idx).toUpperCase(), item);
      const compKey = `${item.pillar}__${item.jawatanRasmi.toUpperCase().trim()}`;
      if (!savedByComposite.has(compKey)) {
        savedByComposite.set(compKey, item);
      }
      const aliasTarget = getLegacySavedAliasTarget(item);
      if (aliasTarget && !savedByAlias.has(aliasTarget)) {
        savedByAlias.set(aliasTarget, item);
      }
      const kodKey = (item.kodMySG || '').toUpperCase().trim();
      if (kodKey) {
        const list = savedByKodQueue.get(kodKey) || [];
        list.push(item);
        savedByKodQueue.set(kodKey, list);
      }
    });

    const consumedSavedIds = new Set<string>();
    const kodFallbackBlockedPrefixes = [
      'JR04',
      'JR12',
      'JR16',
      'JK04',
      'PM01',
      'PM02',
      'PM03',
      'PM04',
    ];

    const upgraded = MYSG_DEFAULT_CATALOG.map((def, defIdx) => {
      const defId = getMySGItemId(def, defIdx);
      const compKey = `${def.pillar}__${def.jawatanRasmi.toUpperCase().trim()}`;
      let matched =
        savedById.get(defId.toUpperCase()) ||
        savedByComposite.get(compKey) ||
        savedByAlias.get(compKey);

      if (matched && consumedSavedIds.has(matched.id || '')) {
        matched = undefined;
      }

      const kodKey = (def.kodMySG || '').toUpperCase().trim();
      const allowKodFallback = !kodFallbackBlockedPrefixes.some((p) => kodKey.startsWith(p));
      if (!matched && allowKodFallback) {
        const candidates = savedByKodQueue.get(kodKey) || [];
        matched = candidates.find((c) => !consumedSavedIds.has(c.id || ''));
      }

      if (matched && matched.id) {
        consumedSavedIds.add(matched.id);
      }

      return {
        ...def,
        id: defId,
        assignedTeacherId: matched?.assignedTeacherId || '',
        assignedTeacherName: matched?.assignedTeacherName || '',
        catatan: matched?.catatan || def.catatan || '',
        customDueDate: matched?.customDueDate || def.customDueDate || '',
        kokoUnitName: matched?.kokoUnitName || def.kokoUnitName,
        kokoGroupId: matched?.kokoGroupId || def.kokoGroupId,
        kokoCategory: matched?.kokoCategory || def.kokoCategory,
        kokoSyncedAhliKeys: matched?.kokoSyncedAhliKeys || def.kokoSyncedAhliKeys,
        ...(Array.isArray(matched?.kokoPenasihatBersama)
          ? { kokoPenasihatBersama: [...matched.kokoPenasihatBersama] }
          : {}),
        ahliList:
          matched?.ahliList && matched.ahliList.length > 0
            ? [...matched.ahliList]
            : def.ahliList
            ? [...def.ahliList]
            : [],
      };
    });

    // Preserve any extra custom items created by the user that were not matched to default catalog slots
    const extraCustomItems = normalizedSaved.filter(
      (item) =>
        item.id &&
        !consumedSavedIds.has(item.id) &&
        !getLegacySavedAliasTarget(item)
    );

    return normalizeMySGItemsJKAhli(reconcileCatalogRequirements([...upgraded, ...extraCustomItems]));
  }

  return normalizeMySGItemsJKAhli(reconcileCatalogRequirements(normalizedSaved));
}

export function computeTeacherWorkloadRadar(
  items: MySGJawatankuasaItem[],
  personnel: PersonnelProfile[]
): TeacherWorkloadRadarItem[] {
  const resolvedItems = resolveMySGItemsWithPersonnel(items, personnel);
  const map = new Map<string, TeacherWorkloadRadarItem>();

  const findOrCreateEntry = (tIdRaw: string, tNameRaw: string): TeacherWorkloadRadarItem | null => {
    const tId = (tIdRaw || '').trim();
    const tName = (tNameRaw || '').trim().toUpperCase();
    if (!tId && !tName) return null;

    let entry = tId ? map.get(tId) : undefined;
    if (!entry && tName) {
      for (const candidate of map.values()) {
        if (candidate.teacherName === tName) {
          entry = candidate;
          break;
        }
      }
    }
    if (!entry) {
      const fallbackKey = tId || tName;
      entry = {
        teacherId: tId || tName,
        teacherName: tName || tId,
        email: '',
        totalMata: 0,
        jrMata: 0,
        positionCount: 0,
        beratCount: 0,
        sederhanaCount: 0,
        ringanCount: 0,
        positions: [],
        ahliCount: 0,
        ahliPositions: [],
      };
      map.set(fallbackKey, entry);
    }
    return entry;
  };

  personnel.forEach((p) => {
    const key = p.id || p.name.toUpperCase();
    map.set(key, {
      teacherId: p.id,
      teacherName: (p.name || '').toUpperCase(),
      email: p.email || '',
      totalMata: 0,
      jrMata: 0,
      positionCount: 0,
      beratCount: 0,
      sederhanaCount: 0,
      ringanCount: 0,
      positions: [],
      ahliCount: 0,
      ahliPositions: [],
    });
  });

  // 1. JR Positions: Jawatan Rasmi & Penyelaras (Berat=3m, Sederhana=2m, Ringan=1m)
  resolvedItems.forEach((item) => {
    const entry = findOrCreateEntry(item.assignedTeacherId || '', item.assignedTeacherName || '');
    if (entry) {
      const mata =
        Number(item.mataBeban) ||
        (item.tahapBeban === 'BERAT' ? 3 : item.tahapBeban === 'SEDERHANA' ? 2 : 1);
      entry.jrMata += mata;
      entry.totalMata += mata;
      entry.positionCount += 1;
      if (item.tahapBeban === 'BERAT') entry.beratCount += 1;
      else if (item.tahapBeban === 'SEDERHANA') entry.sederhanaCount += 1;
      else entry.ringanCount += 1;
      entry.positions.push(item);
    }
  });

  // 2. JK Pure Committee Member Points (1m / unique Jawatankuasa Induk, excluding JR holders of that committee)
  const groupedJK = buildGroupedJKCommittees(resolvedItems, personnel);
  groupedJK.forEach((group) => {
    const representativeItem: MySGJawatankuasaItem = group.jrPositions[0] || {
      kodMySG: group.primaryKodMySG,
      pillar: group.pillar,
      jawatankuasaInduk: group.jawatankuasaInduk,
      jawatanRasmi: `Ahli Jawatankuasa (${group.jawatankuasaInduk})`,
      tahapBeban: 'RINGAN',
      mataBeban: 1,
      skpmBucket: group.skpmBucket,
      skpmStandardRef: `SKPM ${group.skpmBucket} — ${group.jawatankuasaInduk}`,
    };

    group.ahliList.forEach((ahli) => {
      const ahliEntry = findOrCreateEntry(ahli.teacherId, ahli.teacherName);
      if (ahliEntry) {
        ahliEntry.totalMata += 1;
        ahliEntry.ahliCount += 1;
        ahliEntry.ahliPositions.push({
          ...representativeItem,
          jawatankuasaInduk: group.jawatankuasaInduk,
        });
      }
    });
  });

  return Array.from(map.values()).sort(
    (a, b) => b.totalMata - a.totalMata || a.teacherName.localeCompare(b.teacherName)
  );
}

// ============================================================================
// MULTI-SHEET EXCEL / CSV / GOOGLE SHEETS IMPORTER FOR JAWATANKUASA & TAKWIM
// ============================================================================

export interface MySGImportedTakwimReminder {
  id: string;
  title: string;
  dueDate: string;
  pillar: MySGPillar;
  jawatankuasaInduk: string;
  tindakanLabel: string;
  priority: 'TINGGI' | 'SEDERHANA';
}

export interface MySGImportParseResult {
  jrItems: MySGJawatankuasaItem[];
  groupedJK: GroupedJKIndukCommittee[];
  matchedTeacherCount: number;
  duplicateWarnings: string[];
  ignoredSheets: string[];
  ignoredSummaryRows: number;
  scannedSheets: string[];
  takwimReminders: MySGImportedTakwimReminder[];
}

// Known teacher nickname & abbreviation patterns for SJK(C) Chung Hua Balingian (YCC3404)
const TEACHER_ALIAS_PATTERNS: Record<string, string[]> = {
  VICTOR: ['VICTOR YII', 'VICTOR'],
  VY: ['VICTOR YII', 'VICTOR'],
  HO: ['HO HUI HUA', 'HO '],
  HHH: ['HO HUI HUA'],
  KELLY: ['KELLY LAU', 'KELLY'],
  KL: ['KELLY LAU'],
  DORIS: ['DORIS TIONG', 'DORIS'],
  DT: ['DORIS TIONG'],
  LIEW: ['LIEW SHIAO CHING', 'LIEW'],
  LSC: ['LIEW SHIAO CHING'],
  LCI: ['LAI CHIN ING', 'LIEW CHOON ING'],
  LMI: ['LAI MEE ING'],
  LRR: ['LAM RONG RONG', 'LAU RUI RUI'],
  TKI: ['TIONG KO ING', 'TEO KOK ING'],
  NCY: ['NGU CHUI YING'],
  NGU: ['NGU CHUI YING'],
  TYM: ['TEO YANG MING'],
  TEO: ['TEO YANG MING'],
  STEP: ['STEPHANIE WONG', 'STEPHANIE'],
  STEPHANIE: ['STEPHANIE WONG', 'STEPHANIE'],
  SW: ['STEPHANIE WONG'],
  JENNY: ['JENNY WONG', 'JENNY'],
  JW: ['JENNY WONG'],
  NURUL: ['NURUL'],
  ZAIM: ['ZAIM', 'MUHAMMAD FAHIM', 'FAHIM', 'USTAZ'],
  USTAZ: ['ZAIM', 'USTAZ', 'MUHAMMAD FAHIM', 'FAHIM'],
  USTAZAH: ['NURUL', 'USTAZAH'],
  FAHIM: ['MUHAMMAD FAHIM', 'FAHIM'],
  MFA: ['MUHAMMAD FAHIM'],
};

function cleanTeacherCandidateString(raw: string): string {
  return (raw || '')
    .replace(/\b(CIKGU|PN\.?|PUAN|EN\.?|ENCIK|DR\.?|GB|GURU\s+BESAR|PK\s*1|PK\s*PENTADBIRAN|PK\s*HEM|PK\s*KK|PK\s*KOKURIKULUM)\b/gi, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^A-Z0-9\s@/.,;-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function getPersonnelInitials(name: string): string[] {
  const words = (name || '')
    .toUpperCase()
    .split(/[\s,/.-]+/)
    .filter((w) => w && !['BIN', 'BINTI', 'A/L', 'A/P', 'ANAK', 'BT', 'B'].includes(w));
  if (words.length === 0) return [];
  const allInitials = words.map((w) => w[0]).join('');
  const firstTwoInitials = words.length >= 2 ? `${words[0][0]}${words[1][0]}` : allInitials;
  const firstThreeInitials =
    words.length >= 3 ? `${words[0][0]}${words[1][0]}${words[2][0]}` : allInitials;
  return Array.from(new Set([allInitials, firstTwoInitials, firstThreeInitials])).filter(Boolean);
}

export function matchTeacherFromText(
  rawText: string,
  personnel: PersonnelProfile[]
): PersonnelProfile | null {
  const raw = (rawText || '').trim();
  if (!raw || /^(-|—|TIADA|BELUM|KOSONG|TBD|N\/A|NULL|SEMUA\s+GURU)$/i.test(raw)) {
    return null;
  }

  const upperRaw = raw.toUpperCase().trim();
  const cleaned = cleanTeacherCandidateString(raw);

  // 1. Exact full name match
  for (const p of personnel) {
    const pName = (p.name || '').trim().toUpperCase();
    if (!pName) continue;
    if (pName === upperRaw || pName === cleaned) {
      return p;
    }
  }

  // Extract candidate tokens (allowing 2+ char tokens so "HO", "LCI", "LRR", "TKI", "STEP", "ZAIM", "LIEW", "USTAZ", etc. are all evaluated)
  const rawWithoutParens = upperRaw.replace(/\([^)]*\)/g, ' ');
  const candidateTokens = (cleaned || rawWithoutParens)
    .split(/[\s,/;|+&-]+/)
    .map((t) => t.replace(/[^A-Z0-9]/g, '').trim())
    .filter((t) => t.length >= 2 && !['BIN', 'BINTI', 'AP', 'AL', 'ANAK', 'DAN', 'ATAU'].includes(t));

  // 2. Check explicit alias dictionary & teacher initials / short codes (e.g., VICTOR, HO, KELLY, DORIS, LIEW, LCI, LRR, TKI, USTAZ, NURUL, ZAIM, STEP, STEPHANIE, JENNY)
  const checkKeys = Array.from(new Set([cleaned, rawWithoutParens.trim(), ...candidateTokens])).filter(
    Boolean
  );

  for (const key of checkKeys) {
    const aliasPatterns = TEACHER_ALIAS_PATTERNS[key];
    if (aliasPatterns) {
      for (const pattern of aliasPatterns) {
        const hit = personnel.find((p) => {
          const pName = (p.name || '').toUpperCase();
          return pName.includes(pattern.trim());
        });
        if (hit) return hit;
      }
      // Special fallback for USTAZ / ZAIM -> match Guru Pendidikan Islam (GPI / PAI)
      if (key === 'USTAZ' || key === 'ZAIM') {
        const gpiHit = personnel.find(
          (p) =>
            (p.position || '').toUpperCase().includes('GPI') ||
            ((p as any).majorOption || '').toUpperCase() === 'PAI' ||
            (p.name || '').toUpperCase().includes('MUHAMMAD') ||
            (p.name || '').toUpperCase().includes('FAHIM')
        );
        if (gpiHit) return gpiHit;
      }
    }

    // Check against teacher initials (e.g., LCI -> LAI CHIN ING, LRR -> LAM RONG RONG, TKI -> TIONG KO ING) or explicit code
    for (const p of personnel) {
      const pCode = String((p as any).code || '').toUpperCase().trim();
      if (pCode && pCode === key) return p;
      const initialsList = getPersonnelInitials(p.name || '');
      if (key.length >= 2 && key.length <= 4 && initialsList.includes(key)) {
        return p;
      }
    }
  }

  // 3. Full name substring match
  for (const p of personnel) {
    const pName = (p.name || '').trim().toUpperCase();
    if (!pName || pName.length < 4) continue;
    if (upperRaw.includes(pName) || (cleaned.length >= 4 && pName.includes(cleaned))) {
      return p;
    }
  }

  // 4. Token / Word & Prefix match (handles single first/last name tokens like "HO", "LIEW", "VICTOR", "KELLY", "DORIS", "JENNY", "NURUL", "ZAIM", "STEP" -> "STEPHANIE")
  if (candidateTokens.length > 0) {
    let bestMatch: PersonnelProfile | null = null;
    let bestScore = 0;

    for (const p of personnel) {
      const pWords = (p.name || '')
        .toUpperCase()
        .split(/[\s,/.-]+/)
        .filter(Boolean);
      let score = 0;

      candidateTokens.forEach((ct) => {
        if (pWords.includes(ct)) {
          // Exact word match (e.g., "HO", "LIEW", "VICTOR", "KELLY", "DORIS", "JENNY", "NURUL")
          score += ct === pWords[0] ? 3 : 2;
        } else if (ct.length >= 4 && pWords.some((w) => w.startsWith(ct))) {
          // Prefix match (e.g., "STEP" -> "STEPHANIE")
          score += 2;
        }
      });

      if (score > bestScore) {
        bestScore = score;
        bestMatch = p;
      }
    }
    if (bestMatch && bestScore >= 2) {
      return bestMatch;
    }
  }

  return null;
}

/**
 * Detects the 4 official MySG component worksheets from sheet name.
 * Note: Checks KOKURIKULUM before KURIKULUM because "KOKURIKULUM" contains the substring "KURIKULUM".
 */
function detectPillarFromSheetOrText(sheetName: string, fallbackText: string = ''): MySGPillar | null {
  const s = `${sheetName} ${fallbackText}`.toUpperCase();
  if (s.includes('KOKURIKULUM') || s.includes('KOAKADEMIK') || s.includes('SUKAN') || /^4[\s._-]/.test(sheetName.trim())) {
    return 'KOKURIKULUM';
  }
  if (
    s.includes('HAL EHWAL MURID') ||
    /\bHEM\b/.test(s) ||
    s.includes('3. HAL EHWAL') ||
    /^3[\s._-]/.test(sheetName.trim())
  ) {
    return 'HEM';
  }
  if (s.includes('KURIKULUM') || s.includes('PANITIA') || /^2[\s._-]/.test(sheetName.trim())) {
    return 'KURIKULUM';
  }
  if (s.includes('PENTADBIRAN') || s.includes('PENGURUSAN') || /^1[\s._-]/.test(sheetName.trim())) {
    return 'PENTADBIRAN';
  }
  return null;
}

function detectPillarFromWorksheetName(sheetName: string): MySGPillar | null {
  const upper = (sheetName || '').toUpperCase().trim();
  if (upper.includes('RINGKASAN') || upper.includes('TAKWIM') || upper.includes('PERINGATAN')) {
    return null;
  }
  if (upper.includes('KOKURIKULUM')) return 'KOKURIKULUM';
  if (upper.includes('HAL EHWAL MURID') || /\bHEM\b/.test(upper)) return 'HEM';
  if (upper.includes('KURIKULUM')) return 'KURIKULUM';
  if (upper.includes('PENTADBIRAN')) return 'PENTADBIRAN';
  return null;
}

function getSkpmBucketForPillar(pillar: MySGPillar): MySGSkpmBucket {
  switch (pillar) {
    case 'PENTADBIRAN':
      return 'Std 1 & 2';
    case 'KURIKULUM':
      return 'Std 3.1';
    case 'HEM':
      return 'Std 3.3';
    case 'KOKURIKULUM':
      return 'Std 3.2';
  }
}

function parseTahapAndMata(
  rawTahap: string,
  rawMata: string
): { tahapBeban: MySGTahapBeban; mataBeban: number } {
  const t = (rawTahap || '').toString().trim().toUpperCase();
  const m = parseInt((rawMata || '').toString().replace(/[^0-9]/g, ''), 10);

  if (t.includes('BERAT') || m === 3 || t === '3' || t === '3M') {
    return { tahapBeban: 'BERAT', mataBeban: 3 };
  }
  if (t.includes('RINGAN') || m === 1 || t === '1' || t === '1M') {
    return { tahapBeban: 'RINGAN', mataBeban: 1 };
  }
  if (t.includes('SEDERHANA') || m === 2 || t === '2' || t === '2M') {
    return { tahapBeban: 'SEDERHANA', mataBeban: 2 };
  }
  return { tahapBeban: 'SEDERHANA', mataBeban: 2 };
}

function isSummaryOrTotalRow(cells: string[]): boolean {
  const joined = cells.slice(0, 6).join(' ').toUpperCase().trim();
  if (!joined) return true;
  if (
    /\b(JUMLAH\s+MATA|JUMLAH\s+BEBAN|JUMLAH\s+MATA\s+BEBAN|JUMLAH\s+KESELURUHAN|JUMLAH\s+JAWATAN|SUB\s*JUMLAH|GRAND\s+TOTAL)\b/i.test(
      joined
    )
  ) {
    return true;
  }
  const firstNonEmpty = cells.find((c) => c.trim().length > 0)?.trim().toUpperCase() || '';
  if (/^(JUMLAH|TOTAL|RINGKASAN|NOTA|CATATAN\s*:)/i.test(firstNonEmpty)) {
    return true;
  }
  return false;
}

export function parseMySGWorkbook(
  workbook: XLSX.WorkBook,
  personnel: PersonnelProfile[],
  academicYear: string = '2026'
): MySGImportParseResult {
  const jrItems: MySGJawatankuasaItem[] = [];
  const duplicateWarnings: string[] = [];
  const ignoredSheets: string[] = [];
  const scannedSheets: string[] = [];
  const takwimReminders: MySGImportedTakwimReminder[] = [];
  let ignoredSummaryRows = 0;

  // Check if workbook contains the 4 dedicated pillar sheets (Pentadbiran, Kurikulum, Hal Ehwal Murid/HEM, Kokurikulum)
  const hasNamedPillarSheets = workbook.SheetNames.some(
    (sn) => detectPillarFromWorksheetName(sn) !== null
  );

  workbook.SheetNames.forEach((sheetName) => {
    const upperSheet = sheetName.toUpperCase().trim();

    // 1. Automatically skip Ringkasan / Summary sheets
    if (
      upperSheet.includes('RINGKASAN') ||
      upperSheet.includes('SUMMARY') ||
      upperSheet.includes('PANDUAN')
    ) {
      ignoredSheets.push(sheetName);
      return;
    }

    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return;

    const rows2D = XLSX.utils.sheet_to_json<any[]>(sheet, {
      header: 1,
      defval: '',
    });

    if (!rows2D || rows2D.length === 0) return;

    // 2. Handle "Takwim Peringatan Sistem" sheet separately (skipped for JR/JK catalog extraction)
    if (
      upperSheet.includes('TAKWIM') ||
      upperSheet.includes('PERINGATAN') ||
      upperSheet.includes('REMINDER')
    ) {
      let headerIdx = -1;
      let colTarikh = -1;
      let colTajuk = -1;
      let colInduk = -1;
      let colTindakan = -1;
      let colPillar = -1;

      for (let r = 0; r < Math.min(rows2D.length, 15); r++) {
        const rowCells = (rows2D[r] || []).map((c) => String(c || '').trim().toUpperCase());
        const hasTitleOrPerkara = rowCells.some((c) =>
          /PERKARA|TAJUK|AKTIVITI|PERINGATAN|TUGAS/i.test(c)
        );
        const hasDateOrBulan = rowCells.some((c) =>
          /TARIKH|BULAN|MINGGU|MASA|TEMPOH/i.test(c)
        );
        if (hasTitleOrPerkara || hasDateOrBulan) {
          headerIdx = r;
          rowCells.forEach((cell, idx) => {
            if (colTarikh === -1 && /TARIKH|BULAN|TEMPOH|DEADLINE|DUE/i.test(cell)) colTarikh = idx;
            if (colTajuk === -1 && /PERKARA|TAJUK|PERINGATAN|AKTIVITI|TUGAS/i.test(cell))
              colTajuk = idx;
            if (colInduk === -1 && /JAWATANKUASA|UNIT/i.test(cell)) colInduk = idx;
            if (colTindakan === -1 && /TINDAKAN|JAWATAN|SASARAN|GURU/i.test(cell))
              colTindakan = idx;
            if (colPillar === -1 && /BIDANG|TERAS|KOMPONEN/i.test(cell)) colPillar = idx;
          });
          break;
        }
      }

      const startRow = headerIdx >= 0 ? headerIdx + 1 : 1;
      for (let r = startRow; r < rows2D.length; r++) {
        const rowCells = (rows2D[r] || []).map((c) => String(c || '').trim());
        if (rowCells.every((c) => !c)) continue;
        if (isSummaryOrTotalRow(rowCells)) continue;

        const title =
          (colTajuk >= 0 ? rowCells[colTajuk] : rowCells[1] || rowCells[0])?.trim() || '';
        if (!title || title.length < 3) continue;

        const rawDate = (colTarikh >= 0 ? rowCells[colTarikh] : rowCells[0])?.trim() || '';
        const induk =
          (colInduk >= 0 ? rowCells[colInduk] : 'Jawatankuasa Sekolah')?.trim() ||
          'Jawatankuasa Sekolah';
        const tindakan =
          (colTindakan >= 0 ? rowCells[colTindakan] : 'Setiausaha / Penyelaras')?.trim() ||
          'Setiausaha / Penyelaras';
        const rawPillar = colPillar >= 0 ? rowCells[colPillar] : '';
        const pillar =
          detectPillarFromSheetOrText(rawPillar, `${induk} ${title}`) || 'PENTADBIRAN';

        let dueDate = `${academicYear.slice(0, 4)}-03-31`;
        const isoMatch = rawDate.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        const dmyMatch = rawDate.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
        if (isoMatch) {
          dueDate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
        } else if (dmyMatch) {
          dueDate = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
        }

        takwimReminders.push({
          id: `mysg_takwim_${academicYear.replace(/\//g, '-')}_${r + 1}`,
          title,
          dueDate,
          pillar,
          jawatankuasaInduk: induk,
          tindakanLabel: tindakan,
          priority: /MESYUARAT|SKPM|UASA|PBD|PAJSK|AUDIT/i.test(title) ? 'TINGGI' : 'SEDERHANA',
        });
      }
      ignoredSheets.push(sheetName);
      return;
    }

    // 3. Scan the 4 Component Worksheets (Pentadbiran, Kurikulum, Hal Ehwal Murid/HEM, Kokurikulum)
    const sheetPillar = detectPillarFromWorksheetName(sheetName);
    if (hasNamedPillarSheets && !sheetPillar) {
      ignoredSheets.push(sheetName);
      return;
    }

    // Dynamically locate the header row containing "Jawatan Rasmi" (Row 4 / index 3 in v4 template)
    let headerIdx = -1;
    let colKod = -1;
    let colPillar = -1;
    let colInduk = -1;
    let colJawatan = -1;
    let colTahap = -1;
    let colMata = -1;
    let colTugas = -1;
    let colSkpm = -1;
    let colGuru = -1;
    let colAjk = -1;

    for (let r = 0; r < Math.min(rows2D.length, 15); r++) {
      const rowCells = (rows2D[r] || []).map((c) => String(c || '').trim().toUpperCase());
      const hasJawatanRasmi = rowCells.some((c) => c.includes('JAWATAN RASMI'));
      const score = rowCells.filter((c) =>
        /JAWATANKUASA|JAWATAN|BEBAN|MATA|TUGAS|GURU|PERANAN|KOD|SKPM/i.test(c)
      ).length;

      if (hasJawatanRasmi || score >= 3) {
        headerIdx = r;
        rowCells.forEach((cell, idx) => {
          if (colKod === -1 && /\b(KOD|ID\s*MYSG|KOD\s*MYSG|KOD\s*JAWATAN)\b/i.test(cell)) {
            colKod = idx;
          }
          if (colPillar === -1 && /\b(BIDANG|TERAS|KOMPONEN|PILLAR)\b/i.test(cell)) {
            colPillar = idx;
          }
          if (
            colInduk === -1 &&
            !cell.includes('AHLI') &&
            (cell.includes('JAWATANKUASA INDUK') ||
              cell === 'JAWATANKUASA' ||
              cell.includes('NAMA JAWATANKUASA') ||
              cell.includes('UNIT / JAWATANKUASA'))
          ) {
            colInduk = idx;
          }
          if (
            colJawatan === -1 &&
            !cell.includes('JAWATANKUASA') &&
            (cell.includes('JAWATAN RASMI') ||
              cell === 'JAWATAN' ||
              cell.includes('SURAT LANTIKAN') ||
              cell.includes('JAWATAN / PERANAN'))
          ) {
            colJawatan = idx;
          }
          if (
            colTahap === -1 &&
            !cell.includes('MATA') &&
            (cell.includes('TAHAP') || cell.includes('KATEGORI BEBAN') || cell === 'BEBAN')
          ) {
            colTahap = idx;
          }
          if (colMata === -1 && (cell.includes('MATA') || cell.includes('SKOR') || cell.includes('MARKAH'))) {
            colMata = idx;
          }
          if (
            colTugas === -1 &&
            (cell.includes('TUGAS') ||
              cell.includes('SKOP') ||
              cell.includes('DESKRIPSI') ||
              cell.includes('TANGGUNGJAWAB') ||
              cell.includes('PERINGATAN'))
          ) {
            colTugas = idx;
          }
          if (
            colSkpm === -1 &&
            idx !== colTugas &&
            (cell.includes('SKPM') || cell.includes('STANDARD') || cell.includes('SKAS'))
          ) {
            colSkpm = idx;
          }
          if (
            colGuru === -1 &&
            (cell.includes('GURU DILANTIK') ||
              cell.includes('NAMA GURU') ||
              cell.includes('CATATAN'))
          ) {
            colGuru = idx;
          }
          if (colAjk === -1 && (cell.includes('AHLI JAWATANKUASA') || /\bAJK\b/.test(cell))) {
            colAjk = idx;
          }
        });
        if (hasJawatanRasmi) break;
      }
    }

    if (headerIdx === -1) return;

    // Fallback positional column mapping if standard 7-column template order is used
    if (colKod === -1) colKod = 0;
    if (colInduk === -1) colInduk = 1;
    if (colJawatan === -1) colJawatan = 2;
    if (colTahap === -1) colTahap = 3;
    if (colMata === -1) colMata = 4;
    if (colTugas === -1) colTugas = 5;
    if (colGuru === -1) {
      const headerRow = rows2D[headerIdx] || [];
      colGuru = headerRow.length >= 7 ? headerRow.length - 1 : 6;
    }

    scannedSheets.push(sheetName);

    let lastValidInduk = '';

    for (let r = headerIdx + 1; r < rows2D.length; r++) {
      const rowCells = (rows2D[r] || []).map((c) => String(c ?? '').trim());
      if (rowCells.every((c) => !c)) continue;

      const rawKod = (colKod >= 0 ? rowCells[colKod] || '' : '').replace(/\s+/g, ' ').trim();
      let rawInduk = (colInduk >= 0 ? rowCells[colInduk] || '' : '').replace(/\s+/g, ' ').trim();
      const rawJawatan = (colJawatan >= 0 ? rowCells[colJawatan] || '' : '')
        .replace(/\s+/g, ' ')
        .trim();

      // Strictly filter invalid / summary / trailing note rows:
      // Only keep rows where Kod MySG is non-empty, does NOT contain JUMLAH, and Jawatan Rasmi text is non-empty.
      if (
        !rawKod ||
        /JUMLAH|TOTAL/i.test(rawKod) ||
        /JUMLAH/i.test(rawInduk) ||
        /JUMLAH/i.test(rawJawatan) ||
        isSummaryOrTotalRow(rowCells)
      ) {
        if (
          /JUMLAH|TOTAL/i.test(rawKod) ||
          /JUMLAH/i.test(rawInduk) ||
          /JUMLAH/i.test(rawJawatan) ||
          isSummaryOrTotalRow(rowCells)
        ) {
          ignoredSummaryRows += 1;
        }
        continue;
      }

      // Strip trailing standalone note rows (e.g. TS25 / ISPPK / SEGAK notes) where Jawatan Rasmi is empty
      if (!rawJawatan) {
        continue;
      }

      // Skip repeated header rows inside sheet
      if (
        /^KOD\s*MYSG$/i.test(rawKod) ||
        /JAWATANKUASA\s+INDUK/i.test(rawInduk) ||
        /^JAWATAN\s+RASMI/i.test(rawJawatan)
      ) {
        continue;
      }

      // Carry forward Jawatankuasa Induk ONLY if merged cell in Excel and both Kod MySG & Jawatan Rasmi are valid
      if (!rawInduk && lastValidInduk) {
        rawInduk = lastValidInduk;
      }
      if (!rawInduk) {
        rawInduk = 'Jawatankuasa Sekolah';
      }
      lastValidInduk = rawInduk;

      const rowPillarText = colPillar >= 0 ? rowCells[colPillar] || '' : '';
      const komponenKey: MySGPillar =
        sheetPillar ||
        detectPillarFromSheetOrText(rowPillarText, `${rawInduk} ${rawJawatan}`) ||
        'PENTADBIRAN';

      const skpmBucket = getSkpmBucketForPillar(komponenKey);
      const rawTahap = colTahap >= 0 ? rowCells[colTahap] || '' : '';
      const rawMata = colMata >= 0 ? rowCells[colMata] || '' : '';
      const { tahapBeban, mataBeban } = parseTahapAndMata(rawTahap, rawMata);

      const canonicalInduk = getCanonicalJawatankuasaIndukTitle(rawInduk);
      const deskripsiTugas = colTugas >= 0 ? (rowCells[colTugas] || '').trim() : '';
      const rawSkpm = colSkpm >= 0 ? (rowCells[colSkpm] || '').trim() : '';
      const skpmStandardRef =
        rawSkpm || (deskripsiTugas ? deskripsiTugas : `SKPM ${skpmBucket} — ${canonicalInduk}`);

      // Read last column Nama Guru Dilantik (Catatan) and fuzzy-match against personnel roster
      const rawGuru = colGuru >= 0 ? (rowCells[colGuru] || '').trim() : '';
      const matchedTeacher = matchTeacherFromText(rawGuru, personnel);

      const assignedTeacherId = matchedTeacher ? matchedTeacher.id : '';
      const assignedTeacherName = matchedTeacher
        ? (matchedTeacher.name || '').toUpperCase()
        : '';

      // Parse optional AJK column if present
      const parsedAhli: MySGAhliItem[] = [];
      if (colAjk >= 0 && rowCells[colAjk]) {
        const ajkParts = rowCells[colAjk]
          .split(/[,;\n/]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        ajkParts.forEach((part) => {
          const matchedAjk = matchTeacherFromText(part, personnel);
          if (matchedAjk && matchedAjk.id !== assignedTeacherId) {
            parsedAhli.push({
              teacherId: matchedAjk.id,
              teacherName: (matchedAjk.name || '').toUpperCase(),
            });
          }
        });
      }

      // Generate independent unique primary key: ${komponenKey}_${rowNumber}_${jawatanRasmi}
      // NEVER use Kod MySG as unique primary key so positions sharing JR13/PR08, JR16/PR01, JR12 are never overwritten!
      const rowNumber = r + 1;
      const uniqueId = `${komponenKey}_${rowNumber}_${rawJawatan}`;

      const newItem: MySGJawatankuasaItem = {
        id: uniqueId,
        kodMySG: rawKod,
        pillar: komponenKey,
        jawatankuasaInduk: canonicalInduk,
        jawatanRasmi: rawJawatan,
        tahapBeban,
        mataBeban,
        skpmBucket,
        skpmStandardRef,
        deskripsiTugas,
        catatan: rawGuru,
        assignedTeacherId,
        assignedTeacherName,
        ahliList: parsedAhli,
      };

      jrItems.push(newItem);
    }
  });

  const normalizedJrItems = normalizeMySGItemsJKAhli(jrItems);
  const groupedJK = buildGroupedJKCommittees(normalizedJrItems);
  const matchedTeacherCount = normalizedJrItems.filter((i) => Boolean(i.assignedTeacherId)).length;

  return {
    jrItems: normalizedJrItems,
    groupedJK,
    matchedTeacherCount,
    duplicateWarnings,
    ignoredSheets,
    ignoredSummaryRows,
    scannedSheets,
    takwimReminders,
  };
}

/**
 * Generates and downloads a standard multi-sheet Excel template compatible with
 * `iSEPADU_MySG_Jawatankuasa_Tugas_Dan_Peringatan-v3.xlsx`
 */
export function downloadMySGImportTemplateExcel(
  currentItems: MySGJawatankuasaItem[],
  schoolName: string,
  academicYear: string
): void {
  const wb = XLSX.utils.book_new();
  const sourceItems = currentItems.length > 0 ? currentItems : MYSG_DEFAULT_CATALOG;

  // 1. Ringkasan Sheet (automatically ignored on import)
  const grouped = buildGroupedJKCommittees(sourceItems);
  const ringkasanRows = [
    [`RINGKASAN KATALOG JAWATANKUASA & BEBAN TUGAS MYSG — ${schoolName} (SESI ${academicYear})`],
    ['Nota: Helaian Ringkasan ini diabaikan secara automatik semasa proses Import Jawatankuasa.'],
    [],
    ['Bidang / Teras', 'Bil. Jawatan Rasmi (JR)', 'Bil. Jawatankuasa Induk (JK)', 'Jumlah Mata Beban JR'],
    ...(['PENTADBIRAN', 'KURIKULUM', 'HEM', 'KOKURIKULUM'] as MySGPillar[]).map((p) => {
      const pJr = sourceItems.filter((i) => i.pillar === p);
      const pJk = grouped.filter((g) => g.pillar === p);
      const pMata = pJr.reduce((acc, i) => acc + (Number(i.mataBeban) || 2), 0);
      return [p, pJr.length, pJk.length, pMata];
    }),
    [
      'JUMLAH KESELURUHAN',
      sourceItems.length,
      grouped.length,
      sourceItems.reduce((acc, i) => acc + (Number(i.mataBeban) || 2), 0),
    ],
  ];
  const wsRingkasan = XLSX.utils.aoa_to_sheet(ringkasanRows);
  XLSX.utils.book_append_sheet(wb, wsRingkasan, 'Ringkasan');

  // 2. Four Pillar Sheets: 1. Pentadbiran, 2. Kurikulum, 3. Hal Ehwal Murid, 4. Kokurikulum
  const pillarSheets: { pillar: MySGPillar; sheetName: string }[] = [
    { pillar: 'PENTADBIRAN', sheetName: '1. Pentadbiran' },
    { pillar: 'KURIKULUM', sheetName: '2. Kurikulum' },
    { pillar: 'HEM', sheetName: '3. Hal Ehwal Murid' },
    { pillar: 'KOKURIKULUM', sheetName: '4. Kokurikulum' },
  ];

  pillarSheets.forEach(({ pillar, sheetName }) => {
    const pItems = sourceItems.filter((i) => i.pillar === pillar);
    const totalMata = pItems.reduce((acc, i) => acc + (Number(i.mataBeban) || 2), 0);

    const aoa: any[][] = [
      [
        'Kod MySG',
        'Jawatankuasa Induk',
        'Jawatan Rasmi',
        'Tahap Beban',
        'Mata Beban',
        'Deskripsi Tugas & Rujukan SKPM',
        'Nama Guru Dilantik (Catatan)',
      ],
      ...pItems.map((it) => [
        it.kodMySG,
        it.jawatankuasaInduk,
        it.jawatanRasmi,
        it.tahapBeban,
        it.mataBeban,
        it.deskripsiTugas || it.skpmStandardRef || '',
        it.assignedTeacherName || '',
      ]),
      ['JUMLAH', '', `${pItems.length} Jawatan Rasmi`, '', totalMata, '', ''],
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });

  // 3. Takwim Peringatan Sistem Sheet
  const yearNum = academicYear.slice(0, 4) || '2026';
  const takwimRows = [
    [
      'Tarikh Peringatan',
      'Tajuk Peringatan / Tugas',
      'Jawatankuasa Induk',
      'Bidang',
      'Tindakan (Jawatan Rasmi)',
    ],
    [
      `${yearNum}-02-15`,
      'Mesyuarat Pengurusan & Agihan Tugas Guru Bil. 1',
      'JK Pengurusan Sekolah',
      'PENTADBIRAN',
      'Setiausaha Pengurusan & Minit Mesyuarat Guru',
    ],
    [
      `${yearNum}-03-01`,
      'Mesyuarat Jawatankuasa Kurikulum Sekolah (JKS) & Panitia Bil. 1',
      'JK Pengurusan Kurikulum',
      'KURIKULUM',
      'Setiausaha Kurikulum Sekolah',
    ],
    [
      `${yearNum}-03-10`,
      'Mesyuarat Jawatankuasa Hal Ehwal Murid (HEM) & 3K Bil. 1',
      'JK Pengurusan HEM',
      'HEM',
      'Setiausaha Hal Ehwal Murid (HEM)',
    ],
    [
      `${yearNum}-03-20`,
      'Mesyuarat Jawatankuasa Kokurikulum & Penyelarasan PAJSK Bil. 1',
      'JK Pengurusan Kokurikulum & PAJSK',
      'KOKURIKULUM',
      'Setiausaha Kokurikulum',
    ],
  ];
  const wsTakwim = XLSX.utils.aoa_to_sheet(takwimRows);
  XLSX.utils.book_append_sheet(wb, wsTakwim, 'Takwim Peringatan Sistem');

  XLSX.writeFile(
    wb,
    `iSEPADU_MySG_Jawatankuasa_Tugas_Dan_Peringatan-v3_Sesi_${academicYear.replace(/\//g, '-')}.xlsx`
  );
}

export interface MySGSessionDiffResult {
  sourceCount: number;
  targetCount: number;
  missingInTarget: MySGJawatankuasaItem[];
  extraInTarget: MySGJawatankuasaItem[];
  unassignedFromSource: Array<{
    sourceItem: MySGJawatankuasaItem;
    targetItem: MySGJawatankuasaItem;
  }>;
}

function normalizeMySGComparisonId(id?: string): string {
  return String(id || '').replace(/\s+/g, ' ').trim().toUpperCase();
}

function getMySGComparisonSignature(item: MySGJawatankuasaItem): string {
  const pillar = String(item.pillar || 'PENTADBIRAN').toUpperCase().trim();
  const title = String(item.jawatanRasmi || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  const unit = String(item.kokoUnitName || '').replace(/\s+/g, ' ').trim().toUpperCase();
  return unit ? `${pillar}__${title}__UNIT:${unit}` : `${pillar}__${title}`;
}

export function diffMySGCatalogSessions(
  sourceItems: MySGJawatankuasaItem[],
  targetItems: MySGJawatankuasaItem[]
): MySGSessionDiffResult {
  const srcList = Array.isArray(sourceItems) ? sourceItems : [];
  const tgtList = Array.isArray(targetItems) ? targetItems : [];

  const unmatchedTargetIndices = new Set<number>(tgtList.map((_, i) => i));
  const matchedPairs: Array<{ src: MySGJawatankuasaItem; tgt: MySGJawatankuasaItem }> = [];
  const missingInTarget: MySGJawatankuasaItem[] = [];

  const claimTarget = (predicate: (tgt: MySGJawatankuasaItem) => boolean): number => {
    for (const idx of unmatchedTargetIndices) {
      if (predicate(tgtList[idx])) {
        unmatchedTargetIndices.delete(idx);
        return idx;
      }
    }
    return -1;
  };

  for (const src of srcList) {
    const srcId = normalizeMySGComparisonId(src.id);
    const srcSig = getMySGComparisonSignature(src);
    const srcTitleOnly = `${String(src.pillar || '').toUpperCase().trim()}__${String(
      src.jawatanRasmi || ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase()}`;

    let matchedIdx = srcId
      ? claimTarget((t) => normalizeMySGComparisonId(t.id) === srcId)
      : -1;

    if (matchedIdx === -1) {
      matchedIdx = claimTarget((t) => getMySGComparisonSignature(t) === srcSig);
    }

    if (matchedIdx === -1) {
      matchedIdx = claimTarget(
        (t) =>
          `${String(t.pillar || '').toUpperCase().trim()}__${String(t.jawatanRasmi || '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase()}` === srcTitleOnly
      );
    }

    if (matchedIdx !== -1) {
      matchedPairs.push({ src, tgt: tgtList[matchedIdx] });
    } else {
      missingInTarget.push(src);
    }
  }

  const extraInTarget: MySGJawatankuasaItem[] = Array.from(unmatchedTargetIndices)
    .sort((a, b) => a - b)
    .map((idx) => tgtList[idx]);

  const unassignedFromSource = matchedPairs
    .filter(
      ({ src, tgt }) =>
        Boolean((src.assignedTeacherId || '').trim() || (src.assignedTeacherName || '').trim()) &&
        !(tgt.assignedTeacherId || '').trim() &&
        !(tgt.assignedTeacherName || '').trim()
    )
    .map(({ src, tgt }) => ({ sourceItem: src, targetItem: tgt }));

  return {
    sourceCount: srcList.length,
    targetCount: tgtList.length,
    missingInTarget,
    extraInTarget,
    unassignedFromSource,
  };
}

export function mergeMissingItemsFromSourceSession(
  sourceItems: MySGJawatankuasaItem[],
  targetItems: MySGJawatankuasaItem[],
  options?: { preserveSourceAssignments?: boolean }
): {
  items: MySGJawatankuasaItem[];
  addedCount: number;
} {
  const preserveAssignments = options?.preserveSourceAssignments ?? true;
  const diff = diffMySGCatalogSessions(sourceItems, targetItems);
  if (diff.missingInTarget.length === 0) {
    return { items: normalizeMySGItemsJKAhli(targetItems), addedCount: 0 };
  }

  const working = targetItems.map((it) => ({ ...it }));
  for (const missing of diff.missingInTarget) {
    const cloneItem: MySGJawatankuasaItem = {
      ...missing,
      assignedTeacherId: preserveAssignments ? missing.assignedTeacherId || '' : '',
      assignedTeacherName: preserveAssignments ? missing.assignedTeacherName || '' : '',
      ahliList: preserveAssignments && Array.isArray(missing.ahliList) ? [...missing.ahliList] : [],
      ...(preserveAssignments && Array.isArray(missing.kokoPenasihatBersama)
        ? { kokoPenasihatBersama: [...missing.kokoPenasihatBersama] }
        : !preserveAssignments
        ? { kokoPenasihatBersama: [] }
        : {}),
    };
    const lastSamePillarIdx = working.reduce(
      (last, it, idx) => (it.pillar === cloneItem.pillar ? idx : last),
      -1
    );
    const insertAt = lastSamePillarIdx >= 0 ? lastSamePillarIdx + 1 : working.length;
    working.splice(insertAt, 0, cloneItem);
  }

  return {
    items: normalizeMySGItemsJKAhli(reconcileCatalogRequirements(working)),
    addedCount: diff.missingInTarget.length,
  };
}
