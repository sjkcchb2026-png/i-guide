import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  ClipboardCheck,
  Clock,
  Database,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GraduationCap,
  HeartHandshake,
  Home,
  Layers,
  LayoutGrid,
  Lock,
  Mail,
  Network,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Trophy,
  UploadCloud,
  UserSquare,
  Users,
  Users2,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type ModularSearchTarget =
  | { workspace: 'surat-masuk' }
  | { workspace: 'makluman' }
  | { workspace: 'attendance'; subTab?: 'punch' | 'management' }
  | { workspace: 'pentadbiran'; subTab?: 'surat-masuk' | 'makluman' | 'relief' | 'kawalan-program' }
  | {
      workspace: 'academic';
      subTab?: 'pbd' | 'uasa' | 'prasekolah' | 'analysis' | 'timetable' | 'relief' | 'opr';
    }
  | {
      workspace: 'hem';
      viewMode?: 'MOD_GURU' | 'MOD_PENTADBIR';
      adminSubTab?: 'RADAR' | 'SKEMA_RULES' | 'REHAB_MAKP' | 'ROTAN_SULIT';
    }
  | {
      workspace: 'kokurikulum';
      subTab?: 'committee' | 'attendance' | 'meeting-reports' | 'opr' | 'analytics';
    }
  | {
      workspace: 'ai-setiausaha';
      subTab?: 'OPR' | 'MEMO' | 'MINIT' | 'LANTIKAN' | 'SIJIL';
    }
  | {
      workspace: 'carta-organisasi';
      subTab?: 'induk_ringkas' | 'induk_lengkap' | 'kurikulum' | 'hem' | 'kokurikulum';
    }
  | {
      workspace: 'master-data';
      subTab?:
        | 'config'
        | 'academic_years'
        | 'personnel'
        | 'mysg_jawatankuasa'
        | 'carta_organisasi'
        | 'classes'
        | 'subject_allocations'
        | 'students'
        | 'import'
        | 'history'
        | 'audit';
    };

export interface GlobalSearchCatalogItem {
  id: string;
  title: string;
  category: string;
  description: string;
  keywords: string[];
  icon: LucideIcon;
  accentClass: string;
  target: ModularSearchTarget;
  requiresGuru?: boolean;
  requiresPrincipalOrInspector?: boolean;
  requiresGuruBesarOrPK?: boolean;
  requiresRotanConfidential?: boolean;
  locked?: boolean;
}

export const GLOBAL_SEARCH_CATALOG: GlobalSearchCatalogItem[] = [
  // Pantas: Surat Masuk & Makluman
  {
    id: 'quick-surat-masuk',
    title: 'Surat Masuk (PO / Pejabat)',
    category: 'Pentadbiran · Pantas',
    description: 'Pendaftaran surat rasmi masuk 4-hala & agihan tugasan',
    keywords: ['surat', 'surat masuk', 'po', 'pejabat', 'akp', '来信', '公函'],
    icon: Mail,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'surat-masuk' },
  },
  {
    id: 'quick-makluman',
    title: 'Makluman & Tugasan Pintar',
    category: 'Makluman · Pantas',
    description: 'Senarai makluman guru, tarikh akhir, WhatsApp & radar',
    keywords: ['makluman', 'notis', 'pengumuman', 'tugasan', 'whatsapp', '通知', '通告'],
    icon: Bell,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'makluman' },
  },

  // 1. Kehadiran
  {
    id: 'att-hub',
    title: 'Kehadiran Staf (Guru & AKP)',
    category: '1. Kehadiran',
    description: 'Menu modul perekodan punch in/out GPS & laporan guru besar',
    keywords: ['kehadiran', 'punch', 'gps', 'hadir', 'staf', '考勤', '打卡'],
    icon: Clock,
    accentClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    target: { workspace: 'attendance' },
  },
  {
    id: 'att-punch',
    title: 'Kad Perekodan (Punch In / Out)',
    category: '1. Kehadiran',
    description: 'Rekod kehadiran harian dua sesi dengan geofence GPS',
    keywords: ['punch in', 'punch out', 'kad rekod', '签到', '签退'],
    icon: Clock,
    accentClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    target: { workspace: 'attendance', subTab: 'punch' },
  },
  {
    id: 'att-mgmt',
    title: 'Kawalan & Laporan Guru Besar',
    category: '1. Kehadiran',
    description: 'Pemantauan kehadiran staf harian & bulanan pentadbir',
    keywords: ['laporan kehadiran', 'guru besar', 'radar kehadiran', '考勤报告'],
    icon: ShieldCheck,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'attendance', subTab: 'management' },
    requiresPrincipalOrInspector: true,
  },

  // 2. Pentadbiran
  {
    id: 'pentadbiran-hub',
    title: 'Pentadbiran Pejabat & Pengurusan',
    category: '2. Pentadbiran',
    description: 'Surat Masuk (PO), Makluman, Relief, Kawalan Program, AI Setiausaha, Carta Organisasi & Master Data',
    keywords: ['pentadbiran', 'pejabat', 'pengurusan', '行政', '管理'],
    icon: Building2,
    accentClass: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
    target: { workspace: 'pentadbiran' },
  },
  {
    id: 'pentadbiran-relief',
    title: 'Jadual Ganti (Relief Guru)',
    category: '2. Pentadbiran',
    description: 'Agihan guru ganti automatik & rekod ketidakberadaan staf',
    keywords: ['relief', 'ganti', 'guru ganti', '代课', '代课表'],
    icon: Clock,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'pentadbiran', subTab: 'relief' },
  },
  {
    id: 'pentadbiran-kawalan',
    title: 'Kawalan Program (PInTaS · OPPM · PDCA)',
    category: '2. Pentadbiran',
    description: 'Pusat kawalan strategik PInTaS, OPPM dan semakan PDCA',
    keywords: ['kawalan program', 'pintas', 'oppm', 'pdca', '项目控制'],
    icon: Target,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'pentadbiran', subTab: 'kawalan-program' },
    locked: true,
  },

  // 3. Kurikulum
  {
    id: 'kurikulum-hub',
    title: 'Kurikulum & Pentaksiran',
    category: '3. Kurikulum',
    description: 'Menu PBD, UASA, Prasekolah, Analisis, Jadual Waktu, Relief & OPR',
    keywords: ['kurikulum', 'akademik', '课程', '教务'],
    icon: BookOpen,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'academic' },
    requiresGuru: true,
  },
  {
    id: 'kur-pbd',
    title: 'PBD (Pentaksiran Bilik Darjah)',
    category: '3. Kurikulum',
    description: 'Pemasukan Tahap Penguasaan TP1–TP6 dan penjejakan TOV/ETR',
    keywords: ['pbd', 'tp', 'tahap penguasaan', 'pentaksiran bilik darjah', '课堂评估'],
    icon: BookOpen,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'academic', subTab: 'pbd' },
    requiresGuru: true,
  },
  {
    id: 'kur-uasa',
    title: 'UASA (Pentaksiran Sumatif)',
    category: '3. Kurikulum',
    description: 'Pemasukan markah peperiksaan akhir & gred rasmi KPM A–F',
    keywords: ['uasa', 'sumatif', 'markah', 'gred', 'ujian', '考试', '成绩'],
    icon: Award,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'academic', subTab: 'uasa' },
    requiresGuru: true,
  },
  {
    id: 'kur-pra',
    title: 'Pentaksiran Prasekolah Inspirasi',
    category: '3. Kurikulum',
    description: 'Rekod perkembangan murid prasekolah 5 & 6 tahun serta slip A4',
    keywords: ['prasekolah', 'pra', 'slip', 'tadika', '学前班'],
    icon: GraduationCap,
    accentClass: 'text-purple-400 bg-purple-500/15 border-purple-500/30',
    target: { workspace: 'academic', subTab: 'prasekolah' },
    requiresGuru: true,
  },
  {
    id: 'kur-analisis',
    title: 'Analisis Prestasi Akademik',
    category: '3. Kurikulum',
    description: 'Dashboard analisis PBD, UASA dan Prasekolah secara visual',
    keywords: ['analisis', 'graf', 'prestasi', 'laporan pbd', '成绩分析'],
    icon: BarChart3,
    accentClass: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/30',
    target: { workspace: 'academic', subTab: 'analysis' },
    requiresGuru: true,
  },
  {
    id: 'kur-jadual',
    title: 'Jadual Waktu Sekolah & Kelas',
    category: '3. Kurikulum',
    description: 'Matriks agihan waktu, jadual guru individu & jadual induk kelas',
    keywords: ['jadual', 'jadual waktu', 'timetable', 'klinik', '课表', '时间表'],
    icon: Calendar,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'academic', subTab: 'timetable' },
    requiresGuru: true,
  },
  {
    id: 'kur-opr',
    title: 'Laporan OPR Akademik & PLC',
    category: '3. Kurikulum',
    description: 'Pelaporan aktiviti panitia dan Professional Learning Community',
    keywords: ['plc', 'panitia', 'opr akademik', 'aktiviti kurikulum'],
    icon: FileText,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'academic', subTab: 'opr' },
    requiresGuru: true,
  },

  // 4. HEM
  {
    id: 'hem-hub',
    title: 'Hal Ehwal Murid (HEM)',
    category: '4. Hal Ehwal Murid',
    description: 'Sahsiah Bersepadu, Taman Haiwan Kelas, Skema & Pemulihan MAKP',
    keywords: ['hem', 'hal ehwal murid', 'sahsiah', 'disiplin', '学生事务', '品行'],
    icon: HeartHandshake,
    accentClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    target: { workspace: 'hem' },
  },
  {
    id: 'hem-guru',
    title: 'Rekod Sahsiah & Taman Haiwan (Mod Guru)',
    category: '4. Hal Ehwal Murid',
    description: 'Markah merit-demerit pantas, haiwan kelas & TV bilik darjah',
    keywords: ['taman haiwan', 'merit', 'demerit', 'syiling', 'mod guru', '宠物园', '积分'],
    icon: Smartphone,
    accentClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    target: { workspace: 'hem', viewMode: 'MOD_GURU' },
  },
  {
    id: 'hem-radar',
    title: 'Radar Sahsiah (Mod Pentadbir)',
    category: '4. Hal Ehwal Murid',
    description: 'Pantauan skor sahsiah keseluruhan sekolah & murid berisiko',
    keywords: ['radar sahsiah', 'pentadbir hem', 'pk hem', '品行雷达'],
    icon: Building2,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'hem', viewMode: 'MOD_PENTADBIR', adminSubTab: 'RADAR' },
    requiresGuruBesarOrPK: true,
  },
  {
    id: 'hem-skema',
    title: 'Skema Merit & Demerit SPI 7/2003',
    category: '4. Hal Ehwal Murid',
    description: 'Konfigurasi kod amalan baik dan kesalahan sahsiah murid',
    keywords: ['skema', 'merit', 'demerit', 'spi', 'peraturan'],
    icon: ShieldCheck,
    accentClass: 'text-teal-400 bg-teal-500/15 border-teal-500/30',
    target: { workspace: 'hem', viewMode: 'MOD_PENTADBIR', adminSubTab: 'SKEMA_RULES' },
    requiresGuruBesarOrPK: true,
  },
  {
    id: 'hem-rehab',
    title: 'Pemulihan & Anugerah MAKP',
    category: '4. Hal Ehwal Murid',
    description: 'Senarai calon MAKP dan modul pemulihan sahsiah murid',
    keywords: ['makp', 'pemulihan', 'anugerah', 'sijil hem'],
    icon: Award,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'hem', viewMode: 'MOD_PENTADBIR', adminSubTab: 'REHAB_MAKP' },
    requiresGuruBesarOrPK: true,
  },
  {
    id: 'hem-rotan',
    title: 'Rekod Sulit Hukuman Rotan',
    category: '4. Hal Ehwal Murid',
    description: 'Panel sulit Guru Besar & PK HEM mengikut SPI Bil. 7/2003',
    keywords: ['rotan', 'sulit', 'hukuman'],
    icon: ShieldAlert,
    accentClass: 'text-rose-400 bg-rose-500/15 border-rose-500/30',
    target: { workspace: 'hem', viewMode: 'MOD_PENTADBIR', adminSubTab: 'ROTAN_SULIT' },
    requiresRotanConfidential: true,
  },

  // 5. Kokurikulum
  {
    id: 'koko-hub',
    title: 'Pengurusan Kokurikulum (KPM)',
    category: '5. Kokurikulum',
    description: 'Jawatankuasa unit, kehadiran, laporan 12 perjumpaan & Smart OPR',
    keywords: ['kokurikulum', 'koko', '课外活动'],
    icon: Trophy,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'kokurikulum' },
    requiresGuru: true,
  },
  {
    id: 'koko-committee',
    title: 'Jawatankuasa Unit & Guru Penasihat',
    category: '5. Kokurikulum',
    description: 'Penyelenggaraan Unit Beruniform, Kelab, Sukan & Guru Penasihat',
    keywords: ['guru penasihat', 'unit beruniform', 'kelab', 'sukan', 'salin sesi', '顾问老师'],
    icon: Users,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'kokurikulum', subTab: 'committee' },
    requiresGuru: true,
  },
  {
    id: 'koko-attendance',
    title: 'Kehadiran Aktiviti Kokurikulum',
    category: '5. Kokurikulum',
    description: 'Rekod kehadiran mingguan ahli Unit Beruniform, Kelab & Sukan',
    keywords: ['kehadiran koko', 'kedatangan kokurikulum'],
    icon: Calendar,
    accentClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    target: { workspace: 'kokurikulum', subTab: 'attendance' },
    requiresGuru: true,
  },
  {
    id: 'koko-reports',
    title: 'Laporan 12 Perjumpaan Mingguan',
    category: '5. Kokurikulum',
    description: 'Rekod siri perjumpaan mingguan 1–12 mengikut format KPM',
    keywords: ['perjumpaan', '12 kali', 'laporan mingguan koko'],
    icon: FileText,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'kokurikulum', subTab: 'meeting-reports' },
    requiresGuru: true,
  },
  {
    id: 'koko-opr',
    title: 'Smart OPR Kokurikulum & Pertandingan',
    category: '5. Kokurikulum',
    description: 'Pelaporan pertandingan, jurulatih & guru pengiring',
    keywords: ['opr koko', 'pertandingan', 'pengiring', 'jurulatih'],
    icon: Trophy,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'kokurikulum', subTab: 'opr' },
    requiresGuru: true,
  },
  {
    id: 'koko-analytics',
    title: 'Analisis Kokurikulum Sekolah',
    category: '5. Kokurikulum',
    description: 'Statistik penyertaan, kehadiran & pencapaian murid',
    keywords: ['analisis koko', 'statistik kokurikulum'],
    icon: BarChart3,
    accentClass: 'text-purple-400 bg-purple-500/15 border-purple-500/30',
    target: { workspace: 'kokurikulum', subTab: 'analytics' },
    requiresGuru: true,
  },

  // 6. AI Setiausaha
  {
    id: 'ai-hub',
    title: 'AI Setiausaha (Pusat Dokumentasi)',
    category: '2. Pentadbiran · AI Setiausaha',
    description: 'Menu penjana rasmi OPR, Memo, Minit PKPA, Lantikan & Sijil',
    keywords: ['ai setiausaha', 'setiausaha', 'dokumen', '秘书'],
    icon: Bot,
    accentClass: 'text-teal-400 bg-teal-500/15 border-teal-500/30',
    target: { workspace: 'ai-setiausaha' },
  },
  {
    id: 'ai-opr',
    title: 'OPR Pintar SKPM (One Page Report)',
    category: '2. Pentadbiran · AI Setiausaha',
    description: 'Poster A4 One Page Report + 3 Foto Bulat & Radar SKPM',
    keywords: ['opr', 'one page report', 'skpm', 'laporan aktiviti', '一页报告'],
    icon: FileText,
    accentClass: 'text-teal-400 bg-teal-500/15 border-teal-500/30',
    target: { workspace: 'ai-setiausaha', subTab: 'OPR' },
  },
  {
    id: 'ai-memo',
    title: 'Memo Panggilan Mesyuarat',
    category: '2. Pentadbiran · AI Setiausaha',
    description: 'Surat panggilan rasmi KPM & segerak terus ke Makluman',
    keywords: ['memo', 'panggilan mesyuarat', 'surat mesyuarat', '会议通知'],
    icon: Mail,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'ai-setiausaha', subTab: 'MEMO' },
  },
  {
    id: 'ai-minit',
    title: 'Minit Mesyuarat PKPA 2/1991',
    category: '2. Pentadbiran · AI Setiausaha',
    description: 'Import memo, formalisasi AI & Borang Maklum Balas',
    keywords: ['minit', 'minit mesyuarat', 'pkpa', 'maklum balas', '会议记录'],
    icon: ClipboardCheck,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'ai-setiausaha', subTab: 'MINIT' },
  },
  {
    id: 'ai-lantikan',
    title: 'Surat Lantikan MySG',
    category: '2. Pentadbiran · AI Setiausaha',
    description: 'Penjana surat lantikan jawatankuasa guru & keratan akuan',
    keywords: ['surat lantikan', 'lantikan', 'mysg', '委任状'],
    icon: Award,
    accentClass: 'text-purple-400 bg-purple-500/15 border-purple-500/30',
    target: { workspace: 'ai-setiausaha', subTab: 'LANTIKAN' },
  },
  {
    id: 'ai-sijil',
    title: 'Penjana Sijil Rasmi Sekolah',
    category: '2. Pentadbiran · AI Setiausaha',
    description: '6 templat vektor HD untuk sijil penghargaan & pencapaian pukal',
    keywords: ['sijil', 'penghargaan', 'penyertaan', 'pencapaian', '奖状'],
    icon: Sparkles,
    accentClass: 'text-rose-400 bg-rose-500/15 border-rose-500/30',
    target: { workspace: 'ai-setiausaha', subTab: 'SIJIL' },
  },

  // 7. Carta Organisasi
  {
    id: 'carta-hub',
    title: 'Pusat Carta Organisasi Sekolah',
    category: '2. Pentadbiran · Carta Organisasi',
    description: 'Menu 5 paparan carta dinamik segerak MySG & eksport PNG/PDF',
    keywords: ['carta', 'carta organisasi', 'organisasi', '组织图'],
    icon: Network,
    accentClass: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
    target: { workspace: 'carta-organisasi' },
  },
  {
    id: 'carta-ringkas',
    title: 'Carta Induk (Ringkas)',
    category: '2. Pentadbiran · Carta Organisasi',
    description: 'Struktur pentadbiran utama Guru Besar, PK, SU & AKP',
    keywords: ['induk ringkas', 'carta pentadbiran'],
    icon: Network,
    accentClass: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
    target: { workspace: 'carta-organisasi', subTab: 'induk_ringkas' },
  },
  {
    id: 'carta-lengkap',
    title: 'Carta Induk (Lengkap Berkotak)',
    category: '2. Pentadbiran · Carta Organisasi',
    description: 'Carta penuh semua jawatan utama dalam format kotak klasik',
    keywords: ['induk lengkap', 'carta berkotak', 'carta penuh'],
    icon: LayoutGrid,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'carta-organisasi', subTab: 'induk_lengkap' },
  },
  {
    id: 'carta-kurikulum',
    title: 'Carta Jawatankuasa Kurikulum',
    category: '2. Pentadbiran · Carta Organisasi',
    description: 'Ketua Panitia, Guru Kelas & penyelaras akademik',
    keywords: ['carta kurikulum', 'panitia'],
    icon: BookOpen,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'carta-organisasi', subTab: 'kurikulum' },
  },
  {
    id: 'carta-hem',
    title: 'Carta Jawatankuasa HEM',
    category: '2. Pentadbiran · Carta Organisasi',
    description: 'Organisasi Hal Ehwal Murid, RMT, SPBT, Kebajikan & Disiplin',
    keywords: ['carta hem'],
    icon: HeartHandshake,
    accentClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    target: { workspace: 'carta-organisasi', subTab: 'hem' },
  },
  {
    id: 'carta-koko',
    title: 'Carta Jawatankuasa Kokurikulum',
    category: '2. Pentadbiran · Carta Organisasi',
    description: 'Unit Beruniform, Kelab & Sukan termasuk Guru Penasihat Bersama',
    keywords: ['carta koko', 'carta kokurikulum', 'guru penasihat bersama'],
    icon: Trophy,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'carta-organisasi', subTab: 'kokurikulum' },
  },

  // 8. Master Data (SSOT)
  {
    id: 'md-hub',
    title: 'Master Data & Integriti (SSOT)',
    category: '2. Pentadbiran · Master Data',
    description: 'Menu pusat pangkalan data induk sekolah (Pentadbir)',
    keywords: ['master data', 'ssot', 'pangkalan data', '主数据'],
    icon: Database,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'master-data' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-config',
    title: 'Profil & Identiti Sekolah',
    category: '2. Pentadbiran · Master Data',
    description: 'Tetapan nama sekolah, slogan, logo, pas pelawat & pentadbir',
    keywords: ['profil sekolah', 'identiti', 'pas pelawat', 'logo'],
    icon: Settings,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'master-data', subTab: 'config' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-years',
    title: 'Sesi Akademik Sekolah',
    category: '2. Pentadbiran · Master Data',
    description: 'Pengurusan tahun sesi aktif dan sesi perancangan hadapan',
    keywords: ['sesi akademik', 'tahun', 'perancangan'],
    icon: Calendar,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'master-data', subTab: 'academic_years' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-personnel',
    title: 'Profil Guru & Portfolio',
    category: '2. Pentadbiran · Master Data',
    description: 'Senarai staf guru & AKP, jawatan hakiki dan portfolio tugas',
    keywords: ['profil guru', 'senarai guru', 'personel', 'staf', 'akp'],
    icon: UserSquare,
    accentClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    target: { workspace: 'master-data', subTab: 'personnel' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-mysg',
    title: 'Jawatankuasa & Beban MySG',
    category: '2. Pentadbiran · Master Data',
    description: 'Agihan 79 portfolio jawatankuasa MySG & semakan beban tugas',
    keywords: ['mysg', 'jawatankuasa', 'beban', 'portfolio', '委员会'],
    icon: Layers,
    accentClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
    target: { workspace: 'master-data', subTab: 'mysg_jawatankuasa' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-carta',
    title: 'Carta Organisasi (Dalam Master Data)',
    category: '2. Pentadbiran · Master Data',
    description: 'Semakan carta organisasi terus di dalam Master Data',
    keywords: ['carta master data'],
    icon: Network,
    accentClass: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
    target: { workspace: 'master-data', subTab: 'carta_organisasi' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-classes',
    title: 'Kelas & Guru Kelas',
    category: '2. Pentadbiran · Master Data',
    description: 'Penetapan kelas Tahun 1–6, Prasekolah dan lantikan Guru Kelas',
    keywords: ['kelas', 'guru kelas', 'darjah', '班级', '级任'],
    icon: Building2,
    accentClass: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/30',
    target: { workspace: 'master-data', subTab: 'classes' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-allocations',
    title: 'Agihan Mengajar (Jadual)',
    category: '2. Pentadbiran · Master Data',
    description: 'Agihan guru mata pelajaran dan waktu mengajar setiap kelas',
    keywords: ['agihan mengajar', 'subjek', 'waktu mengajar'],
    icon: BookOpen,
    accentClass: 'text-blue-400 bg-blue-500/15 border-blue-500/30',
    target: { workspace: 'master-data', subTab: 'subject_allocations' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-students',
    title: 'Profil Murid & Promosi',
    category: '2. Pentadbiran · Master Data',
    description: 'Senarai murid berdaftar APDM dan naik kelas tahunan',
    keywords: ['murid', 'pelajar', 'promosi', 'apdm', '学生'],
    icon: Users2,
    accentClass: 'text-purple-400 bg-purple-500/15 border-purple-500/30',
    target: { workspace: 'master-data', subTab: 'students' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-import',
    title: 'Import Pintar (IDS)',
    category: '2. Pentadbiran · Master Data',
    description: 'Import guru Google Sheets dan data murid APDM XLSX/CSV',
    keywords: ['import', 'google sheets', 'csv', 'xlsx', 'ids', '导入'],
    icon: UploadCloud,
    accentClass: 'text-teal-400 bg-teal-500/15 border-teal-500/30',
    target: { workspace: 'master-data', subTab: 'import' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-history',
    title: 'Sejarah Import & Rollback',
    category: '2. Pentadbiran · Master Data',
    description: 'Rekod sesi import terdahulu dan pemulihan data',
    keywords: ['sejarah import', 'rollback', 'pemulihan'],
    icon: FolderOpen,
    accentClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
    target: { workspace: 'master-data', subTab: 'history' },
    requiresPrincipalOrInspector: true,
  },
  {
    id: 'md-audit',
    title: 'Log Audit SSOT',
    category: '2. Pentadbiran · Master Data',
    description: 'Jejak audit perubahan rekod induk sekolah',
    keywords: ['audit', 'log', 'jejak'],
    icon: ShieldCheck,
    accentClass: 'text-slate-300 bg-slate-700/30 border-slate-600/40',
    target: { workspace: 'master-data', subTab: 'audit' },
    requiresPrincipalOrInspector: true,
  },
];

interface GlobalModuleSearchBarProps {
  isGuru: boolean;
  isAkp: boolean;
  isPrincipalOrInspector: boolean;
  isGuruBesarOrPK: boolean;
  canAccessRotanConfidential: boolean;
  onSelectTarget: (target: ModularSearchTarget) => void;
}

export const GlobalModuleSearchBar: React.FC<GlobalModuleSearchBarProps> = ({
  isGuru,
  isAkp,
  isPrincipalOrInspector,
  isGuruBesarOrPK,
  canAccessRotanConfidential,
  onSelectTarget,
}) => {
  const [queryText, setQueryText] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const permittedItems = useMemo(() => {
    return GLOBAL_SEARCH_CATALOG.filter((item) => {
      if (item.requiresGuru && (!isGuru || isAkp)) return false;
      if (item.requiresPrincipalOrInspector && !isPrincipalOrInspector) return false;
      if (item.requiresGuruBesarOrPK && !isGuruBesarOrPK) return false;
      if (item.requiresRotanConfidential && !canAccessRotanConfidential) return false;
      return true;
    });
  }, [isGuru, isAkp, isPrincipalOrInspector, isGuruBesarOrPK, canAccessRotanConfidential]);

  const filteredItems = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return permittedItems.slice(0, 8);
    return permittedItems
      .filter((item) => {
        const haystack = [
          item.title,
          item.category,
          item.description,
          ...item.keywords,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .slice(0, 10);
  }, [permittedItems, queryText]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [queryText]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleChoose = (item: GlobalSearchCatalogItem) => {
    setIsOpen(false);
    setQueryText('');
    onSelectTarget(item.target);
  };

  return (
    <div ref={wrapperRef} className="relative w-full lg:w-72 xl:w-80 shrink-0">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={queryText}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQueryText(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIsOpen(true);
              setHighlightIndex((prev) =>
                filteredItems.length === 0 ? 0 : (prev + 1) % filteredItems.length
              );
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIsOpen(true);
              setHighlightIndex((prev) =>
                filteredItems.length === 0
                  ? 0
                  : (prev - 1 + filteredItems.length) % filteredItems.length
              );
              return;
            }
            if (e.key === 'Enter' && isOpen && filteredItems[highlightIndex]) {
              e.preventDefault();
              handleChoose(filteredItems[highlightIndex]);
            }
          }}
          placeholder="Cari modul, OPR, jadual, surat, sijil..."
          aria-label="Cari modul atau fungsi"
          className="w-full bg-slate-900 border border-slate-700/90 focus:border-blue-500 rounded-xl pl-9 pr-8 py-2 text-xs font-medium text-white placeholder:text-slate-400 outline-none transition-colors"
        />
        {queryText && (
          <button
            type="button"
            data-nav-control="true"
            onClick={() => {
              setQueryText('');
              setIsOpen(false);
            }}
            aria-label="Padam carian"
            className="absolute right-2 p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute right-0 left-0 sm:left-auto sm:w-[26rem] mt-2 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden z-50">
          <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between text-[11px] font-semibold text-slate-400">
            <span>
              {queryText.trim()
                ? `Hasil carian (${filteredItems.length})`
                : 'Akses Pantas Semua Modul'}
            </span>
            <span className="text-slate-500">Enter untuk buka</span>
          </div>

          {filteredItems.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              Tiada modul sepadan untuk &ldquo;{queryText}&rdquo;. Cuba kata kunci lain seperti{' '}
              <span className="text-slate-200 font-semibold">OPR</span>,{' '}
              <span className="text-slate-200 font-semibold">PBD</span>,{' '}
              <span className="text-slate-200 font-semibold">Surat</span>, atau{' '}
              <span className="text-slate-200 font-semibold">MySG</span>.
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/70">
              {filteredItems.map((item, idx) => {
                const Icon = item.icon;
                const isHighlighted = idx === highlightIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-nav-control="true"
                    onMouseEnter={() => setHighlightIndex(idx)}
                    onClick={() => handleChoose(item)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-start gap-3 transition-colors cursor-pointer ${
                      isHighlighted ? 'bg-slate-800/90' : 'hover:bg-slate-800/50'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${item.accentClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white truncate">
                          {item.title}
                        </span>
                        {item.locked && (
                          <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {item.category} · {item.description}
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-2" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface ModuleBreadcrumbBarProps {
  parentLabel?: string;
  currentLabel: string;
  onBackToHome: () => void;
  onBackToParent?: () => void;
  rightContent?: React.ReactNode;
  lightSurface?: boolean;
}

export const ModuleBreadcrumbBar: React.FC<ModuleBreadcrumbBarProps> = ({
  parentLabel,
  currentLabel,
  onBackToHome,
  onBackToParent,
  rightContent,
  lightSurface = false,
}) => {
  return (
    <div
      className={`print:hidden flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 ${
        lightSurface
          ? 'bg-white border-slate-200 text-slate-800'
          : 'bg-slate-900 border-slate-800 text-slate-100'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <button
          type="button"
          data-nav-control="true"
          onClick={onBackToHome}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            lightSurface
              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
          }`}
        >
          <Home className="w-3.5 h-3.5 shrink-0" />
          <span>Utama</span>
        </button>

        {parentLabel && onBackToParent && (
          <button
            type="button"
            data-nav-control="true"
            onClick={onBackToParent}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              lightSurface
                ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200'
                : 'bg-slate-800/80 hover:bg-slate-700 text-blue-300 border border-slate-700'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Menu {parentLabel}</span>
          </button>
        )}

        <span
          className={`text-xs font-semibold truncate ${
            lightSurface ? 'text-slate-500' : 'text-slate-400'
          }`}
        >
          / <span className={lightSurface ? 'text-slate-900 font-bold' : 'text-white font-bold'}>{currentLabel}</span>
        </span>
      </div>

      {rightContent && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{rightContent}</div>
      )}
    </div>
  );
};

interface ModularCardProps {
  title: string;
  description: string;
  icon: LucideIcon;
  iconBoxClass: string;
  accentTextClass: string;
  kickerText?: string;
  actionLabel?: string;
  onClick: () => void;
  locked?: boolean;
  highlightBorderClass?: string;
  lightSurface?: boolean;
}

export const ModularCard: React.FC<ModularCardProps> = ({
  title,
  description,
  icon: Icon,
  iconBoxClass,
  accentTextClass,
  kickerText,
  actionLabel = 'Buka Modul',
  onClick,
  locked = false,
  highlightBorderClass,
  lightSurface = false,
}) => {
  return (
    <button
      type="button"
      data-nav-control="true"
      onClick={onClick}
      className={`text-left rounded-2xl p-5 border transition-all cursor-pointer group flex flex-col justify-between min-h-[172px] ${
        lightSurface
          ? `bg-white ${highlightBorderClass || 'border-slate-200 hover:border-blue-400'} shadow-sm hover:shadow-md`
          : `bg-slate-900/95 ${highlightBorderClass || 'border-slate-800 hover:border-slate-600'} shadow-sm hover:bg-slate-900`
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-3 mb-3.5">
          <div
            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${iconBoxClass}`}
          >
            <Icon className="w-5 h-5" />
          </div>
          {(kickerText || locked) && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
              {kickerText && <span>{kickerText}</span>}
              {locked && <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
            </div>
          )}
        </div>

        <h3
          className={`text-base font-bold leading-snug transition-colors ${
            lightSurface
              ? 'text-slate-900 group-hover:text-blue-700'
              : 'text-white group-hover:text-blue-300'
          }`}
        >
          {title}
        </h3>
        <p
          className={`text-xs mt-1.5 leading-relaxed ${
            lightSurface ? 'text-slate-500' : 'text-slate-400'
          }`}
        >
          {description}
        </p>
      </div>

      <div
        className={`pt-3.5 mt-4 border-t flex items-center justify-between text-xs font-bold ${
          lightSurface ? 'border-slate-100' : 'border-slate-800/80'
        } ${accentTextClass}`}
      >
        <span>{locked ? 'Akses Dikunci' : actionLabel}</span>
        <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform shrink-0" />
      </div>
    </button>
  );
};
