import * as XLSX from 'xlsx';
import { PersonnelProfile } from '../types';

export type MySGPillar = 'PENTADBIRAN' | 'KURIKULUM' | 'HEM' | 'KOKURIKULUM';
export type MySGTahapBeban = 'BERAT' | 'SEDERHANA' | 'RINGAN';
export type MySGSkpmBucket = 'Std 1 & 2' | 'Std 3.1' | 'Std 3.2' | 'Std 3.3' | 'Std 5';

export interface MySGAhliItem {
  teacherId: string;
  teacherName: string;
}

export interface MySGJawatankuasaItem {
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
  // ======================== 1. PENTADBIRAN (STD 1 & 2) ========================
  {
    kodMySG: 'JK01-SU-PENGURUSAN',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Sekolah',
    jawatanRasmi: 'Setiausaha Pengurusan & Minit Mesyuarat Guru',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1 & 2.1 — Kepimpinan & Pengurusan Sumber Manusia',
    deskripsiTugas: 'Mengurus surat panggilan, agenda, dan minit Mesyuarat Guru / Pengurusan Sekolah.',
  },
  {
    kodMySG: 'JK01B-PENYELARAS-TAKWIM',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Sekolah',
    jawatanRasmi: 'Penyelaras Perancangan Strategik & Takwim Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.1 — Hala Tuju & Takwim Tahunan Sekolah',
    deskripsiTugas: 'Menyelaras penyediaan Buku Pengurusan & Takwim Persekolahan Tahunan.',
  },
  {
    kodMySG: 'JK02-PENYELARAS-SKPM',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK SKPM Kualiti@Sekolah (SKAS)',
    jawatanRasmi: 'Setiausaha / Penyelaras SKPM Kualiti@Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.2 & 2.1 — Pengurusan Kualiti Sekolah',
    deskripsiTugas: 'Menyelaras evidens SKPM Kualiti@Sekolah (SKAS) dan semakan PPS mengikut standard.',
  },
  {
    kodMySG: 'JK03-PEGAWAI-ASET',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Kewangan & Aset (JKPAK)',
    jawatanRasmi: 'Pegawai Aset Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2 & 2.3 — Pengurusan Kewangan & Aset',
    deskripsiTugas: 'Mengurus pendaftaran KEW.PA, pemeriksaan aset tahunan, dan pelupusan.',
  },
  {
    kodMySG: 'JK04-PENYELARAS-SPLKPM',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Latihan Dalam Perkhidmatan (LDP / SPLKPM)',
    jawatanRasmi: 'Penyelaras LDP / SPLKPM',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.2 — Pembangunan Sumber Manusia',
    deskripsiTugas: 'Memantau mata kredit SPLKPM, kursus LDP, dan pembangunan profesionalisme guru.',
  },
  {
    kodMySG: 'JK05-PENYELARAS-ICT',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Maklumat Sekolah (JPMS / DELIMa / ICT)',
    jawatanRasmi: 'Guru Data & Penyelaras ICT / DELIMa',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4 — Pengurusan Sumber Pendidikan & TMK',
    deskripsiTugas: 'Mengurus data EMIS/MOEIS, akaun DELIMa guru/murid, dan penyelenggaraan ICT.',
  },
  {
    kodMySG: 'JK06-SU-PIBG-SARANA',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Permuafakatan Komuniti & PIBG / PIBKS',
    jawatanRasmi: 'Setiausaha PIBG & Penyelaras Sarana (Aspek 2.7.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.7.1 — Permuafakatan Strategik',
    deskripsiTugas: 'Mengurus Mesyuarat Agung PIBG, minit AJK PIBG, dan rekod penglibatan PIBKS.',
  },

  // ======================== 2. KURIKULUM (STD 3.1) ========================
  {
    kodMySG: 'JK07-SU-KURIKULUM',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kurikulum',
    jawatanRasmi: 'Setiausaha Kurikulum Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.1.1 — Ketetapan Pelaksanaan Kurikulum',
    deskripsiTugas: 'Mengurus Mesyuarat Jawatankuasa Kurikulum Sekolah (JKS) 4 kali setahun & pelaporan.',
  },
  {
    kodMySG: 'JK07B-PENYELARAS-JADUAL',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kurikulum',
    jawatanRasmi: 'Penyelaras Jadual Waktu & Guru Ganti',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.3.1 — Pengurusan Masa Instruksional',
    deskripsiTugas: 'Menyusun Jadual Waktu Induk/Kelas/Guru dan mengurus agihan slip guru ganti harian.',
  },
  {
    kodMySG: 'JK08-SU-PBD-UASA',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pentaksiran Berasaskan Sekolah (PBS / PBD / UASA)',
    jawatanRasmi: 'Setiausaha Peperiksaan (UASA) & Penyelaras PBD',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.4.1 — Pengurusan Penilaian Murid',
    deskripsiTugas: 'Menyelaras pengisian TP PBD, moderasi, pengurusan UASA, dan analisis dialog prestasi.',
  },
  {
    kodMySG: 'JK09-GURU-PSS',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pusat Sumber Sekolah (PSS / NILAM)',
    jawatanRasmi: 'Guru Perpustakaan dan Media (GPM / NILAM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 2.4.1 — Pengurusan Pusat Sumber Sekolah',
    deskripsiTugas: 'Mengurus operasi Pusat Sumber Sekolah, rekod bacaan NILAM, dan bahan bantu mengajar.',
  },
  {
    kodMySG: 'JK10-PENYELARAS-PLC',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Komuniti Pembelajaran Profesional (PLC) & KBAT',
    jawatanRasmi: 'Penyelaras PLC & PAK21 Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.2 — Peningkatan Kualiti Akademik (PLC)',
    deskripsiTugas: 'Menyelaras kitaran PLC panitia, Learning Walks, Peer Coaching, dan pembudayaan KBAT.',
  },
  {
    kodMySG: 'PM11-KP-BM',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Melayu',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Pengurusan Mata Pelajaran (BM)',
    deskripsiTugas: 'Memimpin Panitia BM, mesyuarat panitia, DSKP/RPT, dan program peningkatan BM.',
  },
  {
    kodMySG: 'PM12-KP-BC',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Cina',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Pengurusan Mata Pelajaran (BC)',
    deskripsiTugas: 'Memimpin Panitia BC, mesyuarat panitia, DSKP/RPT, dan program peningkatan BC.',
  },
  {
    kodMySG: 'PM13-KP-BI',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Inggeris & Penyelaras HIP',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Pengurusan Mata Pelajaran (BI)',
    deskripsiTugas: 'Memimpin Panitia BI serta pelaksanaan Highly Immersive Programme (HIP).',
  },
  {
    kodMySG: 'PM14-KP-MT',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Matematik',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Pengurusan Mata Pelajaran (MT)',
    deskripsiTugas: 'Memimpin Panitia Matematik, mesyuarat panitia, dan intervensi numerasi.',
  },
  {
    kodMySG: 'PM15-KP-SN',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Sains',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 — Pengurusan Mata Pelajaran (SN)',
    deskripsiTugas: 'Memimpin Panitia Sains, pengurusan bilik sains, dan amali sains.',
  },
  {
    kodMySG: 'PM16-GURU-PEMULIHAN',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pemulihan Khas & Intervensi Literasi/Numerasi',
    jawatanRasmi: 'Guru Pemulihan Khas / Penyelaras PLA',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.3 — Program Peningkatan Pencapaian Murid',
    deskripsiTugas: 'Mengurus saringan, pengajaran pemulihan khas BM/MT, dan pelaporan intervensi.',
  },

  // ======================== 3. HAL EHWAL MURID (STD 3.3) ========================
  {
    kodMySG: 'JK17-SU-HEM',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan HEM',
    jawatanRasmi: 'Setiausaha Hal Ehwal Murid (HEM)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1 — Ketetapan Pelaksanaan HEM',
    deskripsiTugas: 'Mengurus Mesyuarat JK HEM, pendaftaran murid, APDM/idMe, dan pelaporan HEM.',
  },
  {
    kodMySG: 'JK18-GURU-DISIPLIN-SSDM',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Lembaga Disiplin & Pengawas Sekolah (SSDM)',
    jawatanRasmi: 'Ketua Guru Disiplin & Pengawas (SSDM)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pengurusan Disiplin Murid',
    deskripsiTugas: 'Memantau disiplin murid, amalan baik SSDM, badan pengawas, dan sahsiah murid.',
  },
  {
    kodMySG: 'JK19-PENYELARAS-3K',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan 3K',
    jawatanRasmi: 'Penyelaras Program 3K (Kebersihan, Kesihatan & Keselamatan)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.3.1 & 3.3.4.1 — Keselamatan & Kesihatan Murid',
    deskripsiTugas: 'Menyelaras latihan kebakaran, keceriaan sekolah, rawatan kesihatan/pergigian, dan kantin.',
  },
  {
    kodMySG: 'JK20-PENYELARAS-BANTUAN-RMT-KWAMP',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Bantuan Pelajaran Murid (RMT / KWAMP / BAP)',
    jawatanRasmi: 'Penyelaras Bantuan Murid (RMT, Susu & KWAMP)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan Bantuan Pelajaran Murid',
    deskripsiTugas: 'Mengurus pemilihan murid layak RMT/KWAMP/BAP dan jadual bertugas RMT harian.',
  },
  {
    kodMySG: 'JK21-PENYELARAS-SPBT',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Skim Pinjaman Buku Teks (SPBT)',
    jawatanRasmi: 'Penyelaras SPBT / BOSS',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan SPBT',
    deskripsiTugas: 'Mengurus agihan/pemulangan buku teks, pesanan eSPBT, dan pengurusan bilik BOSS.',
  },
  {
    kodMySG: 'JK22-GURU-BIMBINGAN',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Perkhidmatan Bimbingan & Kaunseling / Guru Penyayang',
    jawatanRasmi: 'Guru Bimbingan & Penyelaras Guru Penyayang',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.6.1 — Perkhidmatan Bimbingan dan Kaunseling',
    deskripsiTugas: 'Melaksanakan sesi bimbingan, psikometrik, amalan Guru Penyayang, dan Ziarah Cakna.',
  },

  // ======================== 4. KOKURIKULUM & KOAKADEMIK (STD 3.2 & STD 5) ========================
  {
    kodMySG: 'JK23-SU-KOKURIKULUM',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Kokurikulum & PAJSK',
    jawatanRasmi: 'Setiausaha Kokurikulum & Penyelaras PAJSK (3.2.1.1 & 3.2.7.1)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.1.1 & 3.2.7.1 — Ketetapan & Pentaksiran PAJSK',
    deskripsiTugas: 'Menyelaras takwim perjumpaan mingguan kokurikulum, mesyuarat JK Koko, dan markah PAJSK.',
  },
  {
    kodMySG: 'JK24-SU-SUKAN',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pembangunan Sukan Sekolah & 1M1S',
    jawatanRasmi: 'Setiausaha Sukan & Penyelaras 1M1S (3.2.4.1 & 3.2.6.1)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 & 3.2.6.1 — Sukan Permainan & Sukan Untuk Semua',
    deskripsiTugas: 'Mengurus Kejohanan Sukan Tahunan, Merentas Desa, latihan rumah sukan, dan 1M1S.',
  },
  {
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-BC',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Cina (BC)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik BC',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan pertandingan koakademik Bahasa Cina.',
  },
  {
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-BM',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Melayu (BM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik BM',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan pertandingan koakademik Bahasa Melayu.',
  },
  {
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-BI',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Inggeris (BI)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik BI',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan pertandingan koakademik Bahasa Inggeris.',
  },
  {
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-STEM',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik STEM (Sains, Matematik & RBT)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik STEM',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan pertandingan STEM, Sains & Matematik.',
  },
  {
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-SENI',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Kesenian & Kebudayaan',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik Kesenian',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan pertandingan kesenian, lukisan & kebudayaan.',
  },
  {
    kodMySG: 'PM25-3.2.5.1-KOAKADEMIK-AGAMA',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Pendidikan Islam (MTQ / Adab) & Moral',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik PAI & Moral',
    deskripsiTugas: 'Menyelaras latihan dan penyertaan pertandingan MTQ, Adab & Nilai.',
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

  items.forEach((item) => {
    const indukKey = normalizeJawatankuasaIndukKey(item.jawatankuasaInduk);
    const canonicalTitle = getCanonicalJawatankuasaIndukTitle(item.jawatankuasaInduk);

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

    group.jrPositions.push(item);

    if (item.assignedTeacherId || item.assignedTeacherName) {
      group.appointedJrTeachers.push({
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
 * Normalizes items so that for each Jawatankuasa Induk, `ahliList` is stored only on its primary JR item
 * and automatically filters out teachers who hold a JR role in that same Jawatankuasa Induk.
 */
export function normalizeMySGItemsJKAhli(
  items: MySGJawatankuasaItem[]
): MySGJawatankuasaItem[] {
  const groups = buildGroupedJKCommittees(items);
  const groupByKey = new Map<string, GroupedJKIndukCommittee>();
  groups.forEach((g) => groupByKey.set(g.indukKey, g));

  const primaryAssignedForGroup = new Set<string>();

  return items.map((item) => {
    const indukKey = normalizeJawatankuasaIndukKey(item.jawatankuasaInduk);
    const canonicalTitle = getCanonicalJawatankuasaIndukTitle(item.jawatankuasaInduk);
    const group = groupByKey.get(indukKey);

    const isPrimary = !primaryAssignedForGroup.has(indukKey);
    if (isPrimary) {
      primaryAssignedForGroup.add(indukKey);
    }

    return {
      ...item,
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
      MYSG_DEFAULT_CATALOG.map((item) => ({
        ...item,
        ahliList: item.ahliList ? [...item.ahliList] : [],
      }))
    );
  }

  // When a saved catalog exists (including custom imported items or edited lists), normalize and preserve it
  const defaultByKod = new Map<string, MySGJawatankuasaItem>();
  MYSG_DEFAULT_CATALOG.forEach((d) => defaultByKod.set(d.kodMySG, d));

  const normalizedSaved: MySGJawatankuasaItem[] = savedList
    .filter((s) => s && (s.kodMySG || s.jawatanRasmi))
    .map((s, idx) => {
      const def = s.kodMySG ? defaultByKod.get(s.kodMySG) : undefined;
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

      return {
        kodMySG: s.kodMySG || `JK-${idx + 1}`,
        pillar,
        jawatankuasaInduk: getCanonicalJawatankuasaIndukTitle(rawInduk),
        jawatanRasmi: s.jawatanRasmi || def?.jawatanRasmi || 'Penyelaras',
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

function cleanTeacherCandidateString(raw: string): string {
  return (raw || '')
    .replace(/\b(CIKGU|PN\.?|PUAN|EN\.?|ENCIK|USTAZ|USTAZAH|DR\.?|GB|GURU\s+BESAR|PK\s*1|PK\s*PENTADBIRAN|PK\s*HEM|PK\s*KK|PK\s*KOKURIKULUM)\b/gi, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^A-Z0-9\s@/.,;-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function matchTeacherFromText(
  rawText: string,
  personnel: PersonnelProfile[]
): PersonnelProfile | null {
  const raw = (rawText || '').trim();
  if (!raw || /^(-|—|TIADA|BELUM|KOSONG|TBD|N\/A|NULL)$/i.test(raw)) {
    return null;
  }

  const upperRaw = raw.toUpperCase();
  const cleaned = cleanTeacherCandidateString(raw);

  // 1. Exact full name match
  for (const p of personnel) {
    const pName = (p.name || '').trim().toUpperCase();
    if (!pName) continue;
    if (pName === upperRaw || pName === cleaned) {
      return p;
    }
  }

  // 2. Substring match (personnel name contained inside raw cell or cleaned cell contained inside personnel name)
  for (const p of personnel) {
    const pName = (p.name || '').trim().toUpperCase();
    if (!pName || pName.length < 4) continue;
    if (upperRaw.includes(pName) || (cleaned.length >= 5 && pName.includes(cleaned))) {
      return p;
    }
  }

  // 3. Token overlap match (at least 2 significant words >= 3 chars matching)
  const candidateTokens = (cleaned || upperRaw)
    .split(/[\s,/;-]+/)
    .filter((t) => t.length >= 3 && !['BIN', 'BINTI', 'A/P', 'A/L', 'ANAK'].includes(t));

  if (candidateTokens.length > 0) {
    let bestMatch: PersonnelProfile | null = null;
    let bestScore = 0;

    for (const p of personnel) {
      const pTokens = (p.name || '')
        .toUpperCase()
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      let hits = 0;
      candidateTokens.forEach((ct) => {
        if (pTokens.includes(ct)) hits += 1;
      });
      if (hits >= 2 && hits > bestScore) {
        bestScore = hits;
        bestMatch = p;
      } else if (candidateTokens.length === 1 && hits === 1 && candidateTokens[0].length >= 5 && bestScore === 0) {
        bestScore = 1;
        bestMatch = p;
      }
    }
    if (bestMatch) return bestMatch;
  }

  return null;
}

function detectPillarFromSheetOrText(sheetName: string, fallbackText: string = ''): MySGPillar | null {
  const s = `${sheetName} ${fallbackText}`.toUpperCase();
  if (s.includes('PENTADBIRAN') || s.includes('PENGURUSAN') || /^1[\s._-]/.test(sheetName.trim())) {
    return 'PENTADBIRAN';
  }
  if (s.includes('KURIKULUM') || s.includes('PANITIA') || /^2[\s._-]/.test(sheetName.trim())) {
    return 'KURIKULUM';
  }
  if (
    s.includes('HAL EHWAL MURID') ||
    /\bHEM\b/.test(s) ||
    s.includes('3. HAL EHWAL') ||
    /^3[\s._-]/.test(sheetName.trim())
  ) {
    return 'HEM';
  }
  if (s.includes('KOKURIKULUM') || s.includes('KOAKADEMIK') || s.includes('SUKAN') || /^4[\s._-]/.test(sheetName.trim())) {
    return 'KOKURIKULUM';
  }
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
  const joined = cells.slice(0, 5).join(' ').toUpperCase().trim();
  if (!joined) return true;
  if (
    /\b(JUMLAH\s+MATA|JUMLAH\s+BEBAN|JUMLAH\s+KESELURUHAN|JUMLAH\s+JAWATAN|SUB\s*JUMLAH|GRAND\s+TOTAL)\b/i.test(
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

  const seenByKod = new Map<string, MySGJawatankuasaItem>();
  const seenByComposite = new Map<string, MySGJawatankuasaItem>();

  workbook.SheetNames.forEach((sheetName) => {
    const upperSheet = sheetName.toUpperCase().trim();

    // 1. Automatically ignore Ringkasan / Summary sheets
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

    // 2. Check if this is the "Takwim Peringatan Sistem" sheet
    if (
      upperSheet.includes('TAKWIM') ||
      upperSheet.includes('PERINGATAN') ||
      upperSheet.includes('REMINDER')
    ) {
      scannedSheets.push(sheetName);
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

        // Normalize dueDate to YYYY-MM-DD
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
      return;
    }

    // 3. Parse JR & JK Pillar Sheets (e.g. 1. Pentadbiran, 2. Kurikulum, 3. Hal Ehwal Murid, 4. Kokurikulum)
    const sheetPillar = detectPillarFromSheetOrText(sheetName);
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
      const score = rowCells.filter((c) =>
        /JAWATANKUASA|JAWATAN|BEBAN|MATA|TUGAS|GURU|PERANAN|KOD|SKPM/i.test(c)
      ).length;

      if (score >= 2) {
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
            (cell.includes('JAWATANKUASA INDUK') ||
              cell === 'JAWATANKUASA' ||
              cell.includes('NAMA JAWATANKUASA') ||
              cell.includes('UNIT / JAWATANKUASA'))
          ) {
            colInduk = idx;
          }
          if (
            colJawatan === -1 &&
            (cell.includes('JAWATAN RASMI') ||
              cell === 'JAWATAN' ||
              cell.includes('PERANAN') ||
              cell.includes('JAWATAN / PERANAN'))
          ) {
            colJawatan = idx;
          }
          if (colTahap === -1 && (cell.includes('TAHAP') || cell.includes('KATEGORI BEBAN') || cell === 'BEBAN')) {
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
          if (colSkpm === -1 && (cell.includes('SKPM') || cell.includes('STANDARD') || cell.includes('SKAS'))) {
            colSkpm = idx;
          }
          if (
            colGuru === -1 &&
            (cell.includes('GURU DILANTIK') ||
              cell.includes('NAMA GURU') ||
              cell.includes('PENYELARAS') ||
              cell.includes('CATATAN'))
          ) {
            colGuru = idx;
          }
          if (colAjk === -1 && (cell.includes('AHLI JAWATANKUASA') || /\bAJK\b/.test(cell))) {
            colAjk = idx;
          }
        });
        break;
      }
    }

    if (headerIdx === -1) return;
    scannedSheets.push(sheetName);

    let lastValidInduk = '';
    let rowCounterInSheet = 0;

    for (let r = headerIdx + 1; r < rows2D.length; r++) {
      const rowCells = (rows2D[r] || []).map((c) => String(c ?? '').trim());
      if (rowCells.every((c) => !c)) continue;

      // Ignore JUMLAH summary rows
      if (isSummaryOrTotalRow(rowCells)) {
        ignoredSummaryRows += 1;
        continue;
      }

      let rawInduk = colInduk >= 0 ? rowCells[colInduk] || '' : '';
      let rawJawatan = colJawatan >= 0 ? rowCells[colJawatan] || '' : '';

      // Carry forward Jawatankuasa Induk for merged cells when Jawatan Rasmi is present
      if (!rawInduk && rawJawatan && lastValidInduk) {
        rawInduk = lastValidInduk;
      }
      if (rawInduk && !rawJawatan) {
        // If only Induk is present without Jawatan Rasmi, default Jawatan Rasmi to Setiausaha / Penyelaras
        rawJawatan = `Penyelaras ${rawInduk}`;
      }
      if (!rawInduk || !rawJawatan) continue;

      // Skip repeated header rows inside sheet
      if (
        /JAWATANKUASA\s+INDUK/i.test(rawInduk) ||
        /JAWATAN\s+RASMI/i.test(rawJawatan)
      ) {
        continue;
      }

      lastValidInduk = rawInduk;
      rowCounterInSheet += 1;

      const rowPillarText = colPillar >= 0 ? rowCells[colPillar] || '' : '';
      const pillar: MySGPillar =
        sheetPillar ||
        detectPillarFromSheetOrText(rowPillarText, `${rawInduk} ${rawJawatan}`) ||
        'PENTADBIRAN';

      const skpmBucket = getSkpmBucketForPillar(pillar);
      const rawTahap = colTahap >= 0 ? rowCells[colTahap] || '' : '';
      const rawMata = colMata >= 0 ? rowCells[colMata] || '' : '';
      const { tahapBeban, mataBeban } = parseTahapAndMata(rawTahap, rawMata);

      const rawKod = colKod >= 0 ? (rowCells[colKod] || '').toUpperCase().trim() : '';
      const pillarPrefix =
        pillar === 'PENTADBIRAN'
          ? 'PENT'
          : pillar === 'KURIKULUM'
          ? 'KURI'
          : pillar === 'HEM'
          ? 'HEM'
          : 'KOKO';
      const generatedKod =
        rawKod && !/^\d+$/.test(rawKod)
          ? rawKod
          : `JK-${pillarPrefix}-${String(rowCounterInSheet).padStart(2, '0')}`;

      const canonicalInduk = getCanonicalJawatankuasaIndukTitle(rawInduk);
      const deskripsiTugas = colTugas >= 0 ? rowCells[colTugas] || '' : '';
      const rawSkpm = colSkpm >= 0 ? rowCells[colSkpm] || '' : '';
      const skpmStandardRef =
        rawSkpm || (deskripsiTugas ? deskripsiTugas : `SKPM ${skpmBucket} — ${canonicalInduk}`);

      const rawGuru = colGuru >= 0 ? rowCells[colGuru] || '' : '';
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

      const compositeKey = `${pillar}__${normalizeJawatankuasaIndukKey(canonicalInduk)}__${rawJawatan
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim()}`;

      // Deduplicate check by Kod or by (Pillar + Jawatankuasa Induk + Jawatan Rasmi)
      const existingByComposite = seenByComposite.get(compositeKey);
      const existingByKod = rawKod && !/^\d+$/.test(rawKod) ? seenByKod.get(generatedKod) : undefined;
      const existing = existingByComposite || existingByKod;

      if (existing) {
        duplicateWarnings.push(
          `Pendua digabungkan: [${existing.kodMySG}] ${rawJawatan} (${canonicalInduk})`
        );
        if (!existing.assignedTeacherId && assignedTeacherId) {
          existing.assignedTeacherId = assignedTeacherId;
          existing.assignedTeacherName = assignedTeacherName;
        }
        if (parsedAhli.length > 0) {
          existing.ahliList = [...(existing.ahliList || []), ...parsedAhli];
        }
        continue;
      }

      // Ensure unique Kod MySG even if auto-generated
      let finalKod = generatedKod;
      let suffix = 2;
      while (seenByKod.has(finalKod)) {
        finalKod = `${generatedKod}-${suffix}`;
        suffix += 1;
      }

      const newItem: MySGJawatankuasaItem = {
        kodMySG: finalKod,
        pillar,
        jawatankuasaInduk: canonicalInduk,
        jawatanRasmi: rawJawatan.trim(),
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

      seenByKod.set(finalKod, newItem);
      seenByComposite.set(compositeKey, newItem);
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
