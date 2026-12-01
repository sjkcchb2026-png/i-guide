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
  // ======================== 1. PENTADBIRAN (22 ITEMS — STD 1 & 2) ========================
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
    id: 'PENTADBIRAN_5_Pegawai Aset Alih Kerajaan (JKPAK)',
    kodMySG: 'JR04 [PEGAWAI ASET]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: 'Pegawai Aset Alih Kerajaan (JKPAK)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pengurusan Aset Alih & Tak Alih',
    deskripsiTugas: 'Merekod pendaftaran KEW.PA, menyelaras pemeriksaan tahunan aset dan menyediakan laporan sukuan JKPAK.',
  },
  {
    id: 'PENTADBIRAN_6_Pegawai Pemeriksa & Lembaga Pelupusan Aset',
    kodMySG: 'JR04 [PEGAWAI ASET]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: 'Pegawai Pemeriksa & Lembaga Pelupusan Aset',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pemeriksaan & Pelupusan Aset',
    deskripsiTugas: 'Melaksanakan pemeriksaan fizikal harta modal/aset bernilai rendah dan menyediakan syor pelupusan KEW.PA.',
  },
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
    kodMySG: 'JR16 [PENYELARAS MAJLIS & PROTOKOL]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Majlis Rasmi, Protokol & Perhimpunan Mingguan',
    jawatanRasmi: 'Penyelaras Siaraya (PA System) & Peralatan Audio Visual',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4.1 — Pengurusan Peralatan Siaraya',
    deskripsiTugas: 'Mengurus dan menyelenggara sistem audio/PA semasa perhimpunan mingguan dan majlis rasmi sekolah.',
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
    id: 'KURIKULUM_10_Guru Perpustakaan dan Media (GPM / Pusat Sumber Sekolah)',
    kodMySG: 'JK04 [PUSAT SUMBER & NILAM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pusat Sumber Sekolah (PSS) & NILAM',
    jawatanRasmi: 'Guru Perpustakaan dan Media (GPM / Pusat Sumber Sekolah)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 2.4.1 — Pengurusan Pusat Sumber Pendidikan',
    deskripsiTugas: 'Mengurus operasi perpustakaan, automasi buku, pengawas PSS, bahan bantu mengajar dan sudut bacaan.',
  },
  {
    id: 'KURIKULUM_11_Penyelaras Program NILAM Sekolah',
    kodMySG: 'JK04 [PUSAT SUMBER & NILAM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pusat Sumber Sekolah (PSS) & NILAM',
    jawatanRasmi: 'Penyelaras Program NILAM Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 2.4.1 & 3.1.2.2 — Pembudayaan Galakan Membaca NILAM',
    deskripsiTugas: 'Memantau perekodan bacaan murid dalam sistem AINS/NILAM serta menganjurkan Kempen Galakan Membaca.',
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
    id: 'KURIKULUM_16_Penyelaras Dasar MBMMBI & Highly Immersive Programme (HIP)',
    kodMySG: 'JK01 [KURIKULUM]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Dasar MBMMBI & HIP Sekolah',
    jawatanRasmi: 'Penyelaras Dasar MBMMBI & Highly Immersive Programme (HIP)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Pengukuhan Dwibahasa MBMMBI & HIP',
    deskripsiTugas: 'Menyelaras aktiviti pengukuhan Bahasa Melayu dan Bahasa Inggeris serta pelaporan skor kendiri HIP.',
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
    id: 'KURIKULUM_27_Ketua Panitia Pendidikan Islam (PAI) & Pendidikan Moral (PM)',
    kodMySG: 'PM01 [KETUA PANITIA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Islam (PAI) & Pendidikan Moral (PM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia PAI/PM & j-QAF',
    deskripsiTugas: 'Memimpin Panitia PAI & Pendidikan Moral, pelaksanaan Kem Bestari Solat, Tasmik/e-Pelaporan j-QAF dan penghayatan nilai murni.',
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
    id: 'HEM_10_Guru Bimbingan & Penyelaras Amalan Guru Penyayang',
    kodMySG: 'JK11 [BIMBINGAN & PENYAYANG]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Bimbingan, Kaunseling & Guru Penyayang',
    jawatanRasmi: 'Guru Bimbingan & Penyelaras Amalan Guru Penyayang',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.6.1 & 3.3.6.2 — Bimbingan & Pentaksiran Psikometrik',
    deskripsiTugas: 'Melaksanakan sesi bimbingan murid, Pentaksiran Psikometrik (PPsi), Amalan Guru Penyayang dan Ziarah Cakna.',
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

  // ======================== 4. KOKURIKULUM (11 ITEMS — STD 3.2 & STD 5) ========================
  {
    id: 'KOKURIKULUM_1_Setiausaha Kokurikulum & Penyelaras PAJSK',
    kodMySG: 'JK12 [PENGURUSAN KOKURIKULUM]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kokurikulum & PAJSK',
    jawatanRasmi: 'Setiausaha Kokurikulum & Penyelaras PAJSK',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.1.1 & 3.2.7.1 — Ketetapan Kokurikulum & Pentaksiran PAJSK',
    deskripsiTugas: 'Menyelaras takwim perjumpaan mingguan (12x setahun), mesyuarat JK Kokurikulum dan pengisian markah PAJSK.',
  },
  {
    id: 'KOKURIKULUM_2_Setiausaha Sukan & Penyelaras 1Murid 1Sukan (1M1S)',
    kodMySG: 'JK13 [PEMBANGUNAN SUKAN & 1M1S]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pembangunan Sukan Sekolah & 1M1S',
    jawatanRasmi: 'Setiausaha Sukan & Penyelaras 1Murid 1Sukan (1M1S)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 & 3.2.6.1 — Sukan/Permainan & Sukan Untuk Semua',
    deskripsiTugas: 'Mengurus Kejohanan Olahraga Tahunan, Merentas Desa, latihan Rumah Sukan, 1M1S dan penyertaan MSSR.',
  },
  {
    id: 'KOKURIKULUM_3_Penyelaras & Ketua Guru Penasihat Badan Beruniform (Tunas Kadet Remaja Sekolah / Pengakap)',
    kodMySG: 'PM02 [BADAN BERUNIFORM]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Badan Beruniform Sekolah',
    jawatanRasmi: 'Penyelaras & Ketua Guru Penasihat Badan Beruniform (Tunas Kadet Remaja Sekolah / Pengakap)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.3.1 — Pengurusan Badan Beruniform',
    deskripsiTugas: 'Menyelaras 12 perjumpaan mingguan unit beruniform, ujian kenaikan pangkat dan Perkhemahan Tahunan.',
  },
  {
    id: 'KOKURIKULUM_4_Penyelaras & Ketua Guru Penasihat Kelab dan Persatuan',
    kodMySG: 'PM03 [KELAB & PERSATUAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kelab dan Persatuan Sekolah',
    jawatanRasmi: 'Penyelaras & Ketua Guru Penasihat Kelab dan Persatuan',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.2.1 — Pengurusan Kelab/Persatuan',
    deskripsiTugas: 'Menyelaras pendaftaran ahli, 12 perjumpaan mingguan kelab/persatuan dan projek inovasi kelab.',
  },
  {
    id: 'KOKURIKULUM_5_Penyelaras & Ketua Guru Penasihat Kelab Sukan dan Permainan',
    kodMySG: 'PM04 [SUKAN & PERMAINAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kelab Sukan dan Permainan',
    jawatanRasmi: 'Penyelaras & Ketua Guru Penasihat Kelab Sukan dan Permainan',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 — Pengurusan Sukan/Permainan',
    deskripsiTugas: 'Menyelaras latihan kemahiran asas sukan/permainan (Badminton, Ping Pong, Bola Keranjang, Olahraga) dan pertandingan antara rumah.',
  },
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
  // Group standalone "Panitia ..." under "JK PANITIA MATA PELAJARAN" if legacy catalog was saved
  if (/^PANITIA\s+(BAHASA|MATEMATIK|SAINS|SEJARAH|REKA\s+BENTUK|PENDIDIKAN|MUZIK|SENI)/i.test(upper)) {
    return 'JK PANITIA MATA PELAJARAN';
  }
  return upper;
}

export function getCanonicalJawatankuasaIndukTitle(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'Jawatankuasa Umum';
  if (/^PANITIA\s+(BAHASA|MATEMATIK|SAINS|SEJARAH|REKA\s+BENTUK|PENDIDIKAN|MUZIK|SENI)/i.test(trimmed)) {
    return 'JK Panitia Mata Pelajaran';
  }
  return trimmed;
}

export function buildGroupedJKCommittees(
  items: MySGJawatankuasaItem[]
): GroupedJKIndukCommittee[] {
  const map = new Map<string, GroupedJKIndukCommittee>();

  items.forEach((item, idx) => {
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

export function mergeMySGCatalogWithSaved(
  savedList?: MySGJawatankuasaItem[] | null
): MySGJawatankuasaItem[] {
  if (!Array.isArray(savedList) || savedList.length === 0) {
    return normalizeMySGItemsJKAhli(
      MYSG_DEFAULT_CATALOG.map((item, idx) => ({
        ...item,
        id: getMySGItemId(item, idx),
        ahliList: item.ahliList ? [...item.ahliList] : [],
      }))
    );
  }

  // When a saved catalog exists (including 79 imported items where multiple items share a Kod MySG),
  // preserve every item by its unique id/row and NEVER collapse items sharing the same Kod MySG.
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

      return {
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
    });

  // If a legacy partial catalog (<= 45 items, e.g. from older 26/40/43-item deduplicated version)
  // was saved in Firestore, upgrade it cleanly to the full 79-item MYSG_DEFAULT_CATALOG while preserving all existing teacher & AJK appointments.
  if (normalizedSaved.length > 0 && normalizedSaved.length <= 45) {
    const savedById = new Map<string, MySGJawatankuasaItem>();
    const savedByComposite = new Map<string, MySGJawatankuasaItem>();
    const savedByKodQueue = new Map<string, MySGJawatankuasaItem[]>();

    normalizedSaved.forEach((item, idx) => {
      savedById.set(getMySGItemId(item, idx).toUpperCase(), item);
      const compKey = `${item.pillar}__${item.jawatanRasmi.toUpperCase().trim()}`;
      if (!savedByComposite.has(compKey)) {
        savedByComposite.set(compKey, item);
      }
      const kodKey = (item.kodMySG || '').toUpperCase().trim();
      if (kodKey) {
        const list = savedByKodQueue.get(kodKey) || [];
        list.push(item);
        savedByKodQueue.set(kodKey, list);
      }
    });

    const consumedSavedIds = new Set<string>();

    const upgraded79 = MYSG_DEFAULT_CATALOG.map((def, defIdx) => {
      const defId = getMySGItemId(def, defIdx);
      const compKey = `${def.pillar}__${def.jawatanRasmi.toUpperCase().trim()}`;
      let matched =
        savedById.get(defId.toUpperCase()) || savedByComposite.get(compKey);

      if (matched && consumedSavedIds.has(matched.id || '')) {
        matched = undefined;
      }

      if (!matched) {
        const kodKey = (def.kodMySG || '').toUpperCase().trim();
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
        ahliList:
          matched?.ahliList && matched.ahliList.length > 0
            ? [...matched.ahliList]
            : def.ahliList
            ? [...def.ahliList]
            : [],
      };
    });

    return normalizeMySGItemsJKAhli(upgraded79);
  }

  return normalizeMySGItemsJKAhli(normalizedSaved);
}

export function computeTeacherWorkloadRadar(
  items: MySGJawatankuasaItem[],
  personnel: PersonnelProfile[]
): TeacherWorkloadRadarItem[] {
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
  items.forEach((item) => {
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
  const groupedJK = buildGroupedJKCommittees(items);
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
      'Setiausaha Kokurikulum & Penyelaras PAJSK',
    ],
  ];
  const wsTakwim = XLSX.utils.aoa_to_sheet(takwimRows);
  XLSX.utils.book_append_sheet(wb, wsTakwim, 'Takwim Peringatan Sistem');

  XLSX.writeFile(
    wb,
    `iSEPADU_MySG_Jawatankuasa_Tugas_Dan_Peringatan-v3_Sesi_${academicYear.replace(/\//g, '-')}.xlsx`
  );
}
