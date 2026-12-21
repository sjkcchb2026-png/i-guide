import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Award,
  Mail,
  ClipboardCheck,
  Calendar,
  Sparkles,
  RefreshCw,
  Printer,
  Download,
  CheckCircle2,
  Plus,
  Trash2,
  Users,
  Send,
  Image as ImageIcon,
  ShieldCheck,
  Archive,
  ClipboardList,
  CheckSquare,
  Square,
  Scissors,
  Layers,
  UserCheck,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  deleteDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { UserProfile, SchoolSettings, PersonnelProfile } from '../../types';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';
import { belongsToSchool, scopedDocId } from '../../utils/schoolTenant';
import { deepSanitizeFirestore } from '../../utils/sanitizeFirestore';
import {
  triggerSmartPrint,
  downloadStandalonePrintHtml,
} from '../../utils/oprPrintHelper';
import {
  ModularCard,
  ModuleBreadcrumbBar,
} from '../Shell/ModularPortalComponents';
import {
  syncDocumentToSchoolDrive,
  buildFallbackDriveHtml,
} from '../../utils/schoolDriveArchive';
import SchoolLogo from '../SchoolLogo';
import {
  SPPKCompetitionFormsModal,
  SPPKInitialData,
} from '../Kokurikulum/SPPKCompetitionFormsModal';
import { OFFICIAL_TEACHERS } from '../../constants/officialRoster';
import {
  MySGJawatankuasaItem,
  MySGPillar,
  MySGAhliItem,
  mergeMySGCatalogWithSaved,
  computeTeacherWorkloadRadar,
  normalizeJawatankuasaIndukKey,
} from '../../utils/mysgJawatankuasaCatalog';
import { extractKokoUnitNameFromItem } from '../../utils/kokoMysgSync';
import {
  downloadAllSuratPelantikanWord,
  downloadAllSuratPelantikanZip,
} from '../../utils/suratLantikanExportHelper';
import {
  AISetiausahaDocument,
  InvitedCommitteeTeacher,
  MinitAttendanceRecord,
  SetiausahaExternalPrefill,
} from './types';
import {
  SKAS_STANDARDS_DICTIONARY,
  SkasStandardGroupKey,
  getSkasGroup,
  resolveSkasSelection,
} from '../../data/skasStandards';
import { ModuleSijil } from './ModuleSijil';

export interface FullMySGPortfolioItem extends MySGJawatankuasaItem {
  legacyCodes?: string[];
  skpmCodeDisplay: string;
  skpmStandardTitle: string;
  skpmAspekTitle: string;
  skpmKualitiStatement: string;
  perincianTugas: string;
  fileRefPrefix: string;
}

// ============================================================================
// 79 OFFICIAL MYSG PORTFOLIOS (22 PENTADBIRAN + 22 KURIKULUM + 19 HEM + 16 KOKO)
// ============================================================================
const OFFICIAL_79_MYSG_PORTFOLIOS: FullMySGPortfolioItem[] = [
  // -------------------- 1. PENTADBIRAN & PENGURUSAN (22) --------------------
  {
    kodMySG: 'JR01 [SU PENGURUSAN]',
    legacyCodes: ['JK01-SU-PENGURUSAN'],
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan & Pentadbiran Sekolah',
    jawatanRasmi: 'Setiausaha Pengurusan & Minit Mesyuarat Guru',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1 & 2.1 — Kepimpinan & Pengurusan Organisasi',
    skpmCodeDisplay: 'STANDARD 1.1 • ASPEK 1.1.1',
    skpmStandardTitle: 'STANDARD 1: KEPIMPINAN & HALA TUJU SEKOLAH',
    skpmAspekTitle: 'ASPEK 1.1.1: PGB SEBAGAI PENERAJU PENGURUSAN ORGANISASI',
    skpmKualitiStatement: 'Pengurusan organisasi dan mesyuarat guru dilaksanakan secara sistematik dan terancang.',
    perincianTugas: 'Mengurus panggilan mesyuarat guru, mencatat minit mengikut PKPA Bil. 2/1991 serta menyelaras maklum balas.',
    fileRefPrefix: '100-1/1',
  },
  {
    kodMySG: 'JR02 [PENYELARAS SKPM]',
    legacyCodes: ['JK02-PENYELARAS-SKPM'],
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK SKPM Kualiti@Sekolah (SKAS)',
    jawatanRasmi: 'Setiausaha / Penyelaras SKPM Kualiti@Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.2 & 2.1 — Pengurusan Kualiti Sekolah',
    skpmCodeDisplay: 'STANDARD 1.1 • ASPEK 1.1.2',
    skpmStandardTitle: 'STANDARD 1: KEPIMPINAN & PENGURUSAN KUALITI',
    skpmAspekTitle: 'ASPEK 1.1.2: PENETAPAN HALA TUJU & PENILAIAN KENDIRI SKPM',
    skpmKualitiStatement: 'Penilaian kendiri sekolah (SKPM Kualiti@Sekolah) diurus secara menyeluruh, telus dan berterusan.',
    perincianTugas: 'Menyelaras Pasukan Pelaksana Standard (PPS), pengumpulan evidens OPR SKPM dan semakan skor tahunan.',
    fileRefPrefix: '100-2/1',
  },
  {
    kodMySG: 'JR03 [GURU DATA & MAKLUMAT]',
    legacyCodes: ['JK05-PENYELARAS-ICT'],
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Maklumat Sekolah (JPMS / EMIS / idMe)',
    jawatanRasmi: 'Guru Data & Maklumat Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.1 — Pengurusan Sumber Manusia & Data',
    skpmCodeDisplay: 'STANDARD 2.1 • ASPEK 2.1.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.1.1: PENGURUSAN SUMBER MANUSIA & MAKLUMAT',
    skpmKualitiStatement: 'Data dan maklumat sekolah diurus secara tepat, sahih dan kemas kini.',
    perincianTugas: 'Mengemas kini data EMIS, e-Operasi, idMe serta menyediakan laporan statistik rasmi sekolah.',
    fileRefPrefix: '100-3/1',
  },
  {
    kodMySG: 'JR04 [PEGAWAI ASET]',
    legacyCodes: ['JK03-PEGAWAI-ASET'],
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aset Alih Kerajaan (JKPAK)',
    jawatanRasmi: 'Pegawai Aset Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pengurusan Aset Alih & Tak Alih',
    skpmCodeDisplay: 'STANDARD 2.2 • ASPEK 2.2.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.2.1: PENGURUSAN ASET ALIH DAN ASET TAK ALIH',
    skpmKualitiStatement: 'Aset alih dan harta modal kerajaan diurus mengikut tatacara perbendaharaan yang berkuat kuasa.',
    perincianTugas: 'Merekod KEW.PA, menyelaras pemeriksaan tahunan aset dan menyediakan laporan JKPAK.',
    fileRefPrefix: '300-1/1',
  },
  {
    kodMySG: 'JR05 [PENYELARAS LDP / SPLKPM]',
    legacyCodes: ['JK04-PENYELARAS-SPLKPM'],
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Latihan Dalam Perkhidmatan (LDP / SPLKPM)',
    jawatanRasmi: 'Setiausaha LDP & Penyelaras SPLKPM',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.2 — Pembangunan Sumber Manusia',
    skpmCodeDisplay: 'STANDARD 2.1 • ASPEK 2.1.2',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.1.2: PEMBANGUNAN SUMBER MANUSIA (SPLKPM)',
    skpmKualitiStatement: 'Pembangunan profesionalisme berterusan (CPD/LDP) guru diurus secara terancang dan berfokus.',
    perincianTugas: 'Merancang kursus dalaman LDP, memantau mata kredit SPLKPM guru dan mendokumentasi OPR latihan.',
    fileRefPrefix: '500-4/1',
  },
  {
    kodMySG: 'JR06 [PENYELARAS ICT & DELIMA]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Penyelarasan Bestari, ICT & Pelantar DELIMa KPM',
    jawatanRasmi: 'Penyelaras ICT & Pentadbir DELIMa Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4.1 — Pengurusan Sumber Pendidikan & TMK',
    skpmCodeDisplay: 'STANDARD 2.4 • ASPEK 2.4.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.4.1: PENGURUSAN SUMBER PENDIDIKAN DAN TMK',
    skpmKualitiStatement: 'Kemudahan ICT dan pelantar pembelajaran digital DELIMa diurus secara optimum.',
    perincianTugas: 'Mengurus akaun DELIMa guru dan murid, penyelenggaraan peranti ICT dan pembudayaan digital.',
    fileRefPrefix: '100-6/1',
  },
  {
    kodMySG: 'JR07 [SU PIBG & SARANA]',
    legacyCodes: ['JK06-SU-PIBG-SARANA'],
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Permuafakatan Komuniti, PIBG & PIBKS',
    jawatanRasmi: 'Setiausaha PIBG & Penyelaras Sarana Ibu Bapa (2.7.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.7.1 — Permuafakatan Strategik',
    skpmCodeDisplay: 'STANDARD 2.7 • ASPEK 2.7.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.7.1: PERMUAFAKATAN STRATEGIK (PIBG / KOMUNITI / LPS)',
    skpmKualitiStatement: 'Permuafakatan strategik bersama ibu bapa, komuniti dan pihak swasta diurus secara aktif.',
    perincianTugas: 'Mengurus mesyuarat AJK PIBG, Mesyuarat Agung Tahunan serta rekod penglibatan PIBKS dan sumbangan komuniti.',
    fileRefPrefix: '100-7/1',
  },
  {
    kodMySG: 'JR08 [SU KEWANGAN & AKAUN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Kewangan & Akaun Sekolah (JPKA)',
    jawatanRasmi: 'Setiausaha JPKA & Penyelaras PCG',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.3.1 — Pengurusan Kewangan',
    skpmCodeDisplay: 'STANDARD 2.3 • ASPEK 2.3.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.3.1: PENGURUSAN KEWANGAN SEKOLAH',
    skpmKualitiStatement: 'Kewangan sekolah dan peruntukan PCG diurus secara patuh prosedur dan berintegriti.',
    perincianTugas: 'Menyelaras anggaran belanja mengurus (ABM), kertas kerja perolehan dan mesyuarat JPKA suku tahunan.',
    fileRefPrefix: '400-1/1',
  },
  {
    kodMySG: 'JR09 [PEGAWAI PEMERIKSA ASET]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pemeriksaan & Verifikasi Aset Sekolah',
    jawatanRasmi: 'Pegawai Pemeriksa Harta Modal & Aset Alih',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pemeriksaan Aset',
    skpmCodeDisplay: 'STANDARD 2.2 • ASPEK 2.2.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.2.1: PEMERIKSAAN HARTA MODAL DAN ASET BERNILAI RENDAH',
    skpmKualitiStatement: 'Pemeriksaan fizikal aset dilaksanakan secara berkala dan direkodkan dengan lengkap.',
    perincianTugas: 'Melaksanakan pemeriksaan fizikal aset sekolah sekurang-kurangnya sekali setahun dan melengkapkan KEW.PA-11.',
    fileRefPrefix: '300-1/2',
  },
  {
    kodMySG: 'JR10 [LEMBAGA PELUPUSAN ASET]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Lembaga Pemeriksa Pelupusan Aset (PEP)',
    jawatanRasmi: 'Ahli Lembaga Pemeriksa Pelupusan Aset',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.2.1 — Pelupusan Aset',
    skpmCodeDisplay: 'STANDARD 2.2 • ASPEK 2.2.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.2.1: PENGURUSAN PELUPUSAN ASET ALIH',
    skpmKualitiStatement: 'Proses pelupusan aset usang atau rosak diurus mengikut tatacara perbendaharaan.',
    perincianTugas: 'Memeriksa aset yang dicadangkan untuk pelupusan dan menyediakan laporan syor pelupusan KEW.PA.',
    fileRefPrefix: '300-1/3',
  },
  {
    kodMySG: 'JR11 [PENYELARAS PBPPP & PRESTASI]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Penilaian Bersepadu Pegawai Perkhidmatan Pendidikan (PBPPP)',
    jawatanRasmi: 'Setiausaha Jawatankuasa PBPPP Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.1 — Penilaian Prestasi Staf',
    skpmCodeDisplay: 'STANDARD 2.1 • ASPEK 2.1.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.1.1: PENGURUSAN PENILAIAN PRESTASI (PBPPP)',
    skpmKualitiStatement: 'Penilaian prestasi tahunan warga sekolah dilaksanakan secara adil, telus dan profesional.',
    perincianTugas: 'Menyelaras fail pengurusan PBPPP, taklimat keberhasilan dan jadual penilaian pertama serta akhir.',
    fileRefPrefix: '500-2/1',
  },
  {
    kodMySG: 'JKPB01 [SU JADUAL WAKTU & GANTI]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Jadual Waktu Induk & Guru Ganti (Relief)',
    jawatanRasmi: 'Setiausaha Jadual Waktu & Penyelaras Guru Ganti',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.2.1 & 3.1.1 — Pengurusan Jadual Waktu & MMI',
    skpmCodeDisplay: 'STANDARD 1.2 • ASPEK 1.2.1',
    skpmStandardTitle: 'STANDARD 1: KEPIMPINAN & MELINDUNGI MASA INSTRUKSIONAL (MMI)',
    skpmAspekTitle: 'ASPEK 1.2.1: PENGURUSAN JADUAL WAKTU DAN JADUAL GURU GANTI',
    skpmKualitiStatement: 'Jadual waktu dan jadual guru ganti diurus secara cekap bagi melindungi masa instruksional (MMI).',
    perincianTugas: 'Menyusun jadual waktu induk/kelas/persendirian dan mengurus agihan guru ganti harian.',
    fileRefPrefix: '600-2/1',
  },
  {
    kodMySG: 'JKPB02 [SU TAKWIM & BUKU PENGURUSAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Buku Pengurusan & Takwim Tahunan Sekolah',
    jawatanRasmi: 'Penyelaras Buku Pengurusan & Takwim Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.1 — Perancangan Tahunan Sekolah',
    skpmCodeDisplay: 'STANDARD 1.1 • ASPEK 1.1.1',
    skpmStandardTitle: 'STANDARD 1: KEPIMPINAN & PERANCANGAN STRATEGIK',
    skpmAspekTitle: 'ASPEK 1.1.1: BUKU PENGURUSAN DAN TAKWIM TAHUNAN SEKOLAH',
    skpmKualitiStatement: 'Takwim dan buku panduan pengurusan tahunan sekolah disediakan secara komprehensif.',
    perincianTugas: 'Mengumpul takwim semua unit (Pentadbiran, Kurikulum, HEM, Kokurikulum) dan menerbitkan Buku Pengurusan.',
    fileRefPrefix: '100-1/2',
  },
  {
    kodMySG: 'JKPB03 [PENYELARAS PSO / PERANCANGAN STRATEGIK]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Perancangan Strategik Organisasi (PSO)',
    jawatanRasmi: 'Setiausaha Perancangan Strategik Organisasi (PSO)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 1.1.1 — Perancangan Strategik Sekolah',
    skpmCodeDisplay: 'STANDARD 1.1 • ASPEK 1.1.1',
    skpmStandardTitle: 'STANDARD 1: KEPIMPINAN & HALA TUJU',
    skpmAspekTitle: 'ASPEK 1.1.1: PELAN STRATEGIK, TAKTIKAL DAN OPERASI (PSO)',
    skpmKualitiStatement: 'Pelan Strategik Organisasi (PSO) dirangka, dipantau dan dinilai secara berfokus.',
    perincianTugas: 'Menyelaras penyediaan Pelan Strategik, Pelan Taktikal dan Pelan Operasi (OPPM) bagi semua bidang.',
    fileRefPrefix: '100-1/3',
  },
  {
    kodMySG: 'JKPB04 [PENYELARAS INFRASTRUKTUR & FIZIKAL]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Penyelenggaraan Prasarana & Persekitaran Fizikal',
    jawatanRasmi: 'Penyelaras Prasarana & Fizikal Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.5.1 — Penyelenggaraan Persekitaran Fizikal',
    skpmCodeDisplay: 'STANDARD 2.5 • ASPEK 2.5.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.5.1: PERSEKITARAN FIZIKAL DISELENGGARA SECARA SISTEMATIK',
    skpmKualitiStatement: 'Bangunan, kemudahan asas dan persekitaran fizikal sekolah berada dalam keadaan selamat dan kondusif.',
    perincianTugas: 'Memantau keselamatan bangunan, perabot bilik darjah serta melaporkan keperluan penyelenggaraan.',
    fileRefPrefix: '200-1/1',
  },
  {
    kodMySG: 'JKPB05 [PENYELARAS BILIK KHAS]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Bilik-Bilik Khas Sekolah',
    jawatanRasmi: 'Penyelaras Bilik Khas (Makmal Sains, Bengkel RBT, Bilik Muzik & Bilik Guru)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.5.1 — Pengurusan Bilik Khas',
    skpmCodeDisplay: 'STANDARD 2.5 • ASPEK 2.5.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.5.1: PENGURUSAN DAN KECERIAAN BILIK-BILIK KHAS',
    skpmKualitiStatement: 'Bilik-bilik khas diurus secara kemas, selamat dan berfungsi menyokong PdP.',
    perincianTugas: 'Menyelaras peraturan penggunaan, rekod log masuk dan keceriaan semua bilik khas sekolah.',
    fileRefPrefix: '200-2/1',
  },
  {
    kodMySG: 'JKPB06 [PENYELARAS IKLIM & KECERIAAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Iklim Sekolah, Keceriaan & Perpaduan (RIMUP)',
    jawatanRasmi: 'Penyelaras Iklim Sekolah & Program Perpaduan',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.5.2 & 2.6.1 — Iklim Kondusif & Perpaduan',
    skpmCodeDisplay: 'STANDARD 2.6 • ASPEK 2.6.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.6.1: PEMUPUKAN PERPADUAN DAN IKLIM SEKOLAH HARMONI',
    skpmKualitiStatement: 'Suasana sekolah yang harmoni, ceria dan menghormati kepelbagaian budaya dipupuk secara berterusan.',
    perincianTugas: 'Menyelaras papan kenyataan utama, mural pendidikan dan sambutan perayaan silang budaya warga sekolah.',
    fileRefPrefix: '100-8/1',
  },
  {
    kodMySG: 'JKPB07 [PENYELARAS BENCANA & KECEMASAN]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Bencana & Keselamatan Kecemasan Sekolah',
    jawatanRasmi: 'Penyelaras Pengurusan Bencana & Banjir Sekolah',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.5.1 — Kesiapsiagaan Bencana',
    skpmCodeDisplay: 'STANDARD 2.5 • ASPEK 2.5.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.5.1: PENGURUSAN KESELAMATAN DAN BENCANA ALAM',
    skpmKualitiStatement: 'Prosedur operasi standard (SOP) menghadapi bencana dan kecemasan diurus dengan rapi.',
    perincianTugas: 'Menyediakan pelan tindakan kecemasan/banjir dan menyelaras komunikasi pantas bersama agensi keselamatan.',
    fileRefPrefix: '200-3/1',
  },
  {
    kodMySG: 'JKPB08 [PENYELARAS ADUAN & INTEGRITI]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Pengurusan Aduan Awam, Integriti & Tatatertib',
    jawatanRasmi: 'Penyelaras Aduan Pelanggan & Integriti',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.1 — Tadbir Urus Berintegriti',
    skpmCodeDisplay: 'STANDARD 2.1 • ASPEK 2.1.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.1.1: TADBIR URUS INTEGRITI DAN MAKLUM BALAS PELANGGAN',
    skpmKualitiStatement: 'Maklum balas pelanggan dan budaya kerja berintegriti diurus mengikut garis panduan KPM.',
    perincianTugas: 'Merekod maklum balas/aduan ibu bapa secara profesional dan menyelaras pembudayaan integriti.',
    fileRefPrefix: '100-9/1',
  },
  {
    kodMySG: 'JKPB09 [PENYELARAS DOKUMENTASI & MAJALAH]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Dokumentasi, Fotografi & Penerbitan Sekolah',
    jawatanRasmi: 'Penyelaras Dokumentasi & Arkib Digital Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.4.1 — Pengurusan Sumber & Dokumentasi',
    skpmCodeDisplay: 'STANDARD 2.4 • ASPEK 2.4.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.4.1: PENGURUSAN REKOD DAN DOKUMENTASI SEKOLAH',
    skpmKualitiStatement: 'Setiap program utama sekolah didokumentasikan secara lengkap melalui pelaporan OPR dan arkib foto.',
    perincianTugas: 'Menyelaras rakaman foto rasmi, arkib buletin sekolah dan penyimpanan evidens digital.',
    fileRefPrefix: '100-10/1',
  },
  {
    kodMySG: 'JKPB10 [PENYELARAS KEBIRUS / KEBAJIKAN STAF]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'Kelab Bilik Guru & Kebajikan Staf (KEBIRUS)',
    jawatanRasmi: 'Pengerusi / Setiausaha Kelab Kebajikan Guru & Staf',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.6.1 — Hubungan Harmoni Warga Sekolah',
    skpmCodeDisplay: 'STANDARD 2.6 • ASPEK 2.6.1',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.6.1: KEBAJIKAN DAN SEMANGAT KEKITAAN WARGA SEKOLAH',
    skpmKualitiStatement: 'Kebajikan dan kesejahteraan emosi guru serta AKP sentiasa dipelihara.',
    perincianTugas: 'Mengurus aktiviti kebajikan staf, sambutan Hari Guru dan keceriaan ruang kerja bilik guru.',
    fileRefPrefix: '100-11/1',
  },
  {
    kodMySG: 'JKPB11 [PENYELARAS KAJIAN TINDAKAN & INOVASI]',
    pillar: 'PENTADBIRAN',
    jawatankuasaInduk: 'JK Kajian Tindakan, Inovasi & Amalan Terbaik',
    jawatanRasmi: 'Penyelaras Kajian Tindakan & Inovasi Sekolah',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 1 & 2',
    skpmStandardRef: 'SKPM Standard 2.1.2 — Pembudayaan Inovasi & Kajian Tindakan',
    skpmCodeDisplay: 'STANDARD 2.1 • ASPEK 2.1.2',
    skpmStandardTitle: 'STANDARD 2: PENGURUSAN ORGANISASI',
    skpmAspekTitle: 'ASPEK 2.1.2: PEMBUDAYAAN KAJIAN TINDAKAN DAN INOVASI',
    skpmKualitiStatement: 'Amalan kajian tindakan dan inovasi pendidikan digalakkan bagi meningkatkan kualiti sekolah.',
    perincianTugas: 'Membimbing penghasilan sekurang-kurangnya satu kajian tindakan/inovasi panitia setiap tahun.',
    fileRefPrefix: '100-12/1',
  },
];

// -------------------- 2. KURIKULUM & AKADEMIK (22) --------------------
const KURIKULUM_22_PORTFOLIOS: FullMySGPortfolioItem[] = [
  {
    kodMySG: 'JR12 [SU KURIKULUM]',
    legacyCodes: ['JK07-SU-KURIKULUM'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'Jawatankuasa Kurikulum Sekolah (JKS)',
    jawatanRasmi: 'Setiausaha Kurikulum Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.1.1 — Ketetapan Pelaksanaan Kurikulum',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.1',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.1: KETETAPAN PELAKSANAAN KURIKULUM',
    skpmKualitiStatement: 'Pelaksanaan kurikulum diurus secara sistematik dan terancang mengikut dasar KPM.',
    perincianTugas: 'Mengurus Mesyuarat Jawatankuasa Kurikulum Sekolah (JKS) 4 kali setahun, memantau fail induk panitia dan penyelarasan DSKP.',
    fileRefPrefix: '600-1/1',
  },
  {
    kodMySG: 'JR13 [SU PEPERIKSAAN & UASA]',
    legacyCodes: ['JK08-SU-PBD-UASA'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pentaksiran & Ujian Akhir Sesi Akademik (UASA)',
    jawatanRasmi: 'Setiausaha Peperiksaan Dalaman & UASA',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.4.1 — Pengurusan Penilaian Murid',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.4',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.4: PENGURUSAN PENILAIAN MURID (UASA & PENTAKSIRAN)',
    skpmKualitiStatement: 'Peperiksaan dan pentaksiran sumatif (UASA) diurus secara sistematik, telus dan berintegriti.',
    perincianTugas: 'Menyelaras jadual UASA, moderasi kertas soalan, kemasukan markah idMe serta analisis prestasi akademik.',
    fileRefPrefix: '600-4/1',
  },
  {
    kodMySG: 'JR14 [PENYELARAS PBD & PBS]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pentaksiran Bilik Darjah (PBD) & Penjaminan Kualiti 4P',
    jawatanRasmi: 'Penyelaras Pentaksiran Bilik Darjah (PBD)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.4.1 — Pentaksiran Bilik Darjah (PBD)',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.4',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.4: PENGURUSAN PENTAKSIRAN BILIK DARJAH (PBD & 4P)',
    skpmKualitiStatement: 'Pentaksiran Bilik Darjah (PBD) dilaksanakan secara berterusan dengan penjaminan kualiti 4P.',
    perincianTugas: 'Menyelaras pengumpulan Tahap Penguasaan (TP1–TP6), pementoran, penyelarasan dan pengesanan PBD.',
    fileRefPrefix: '600-4/2',
  },
  {
    kodMySG: 'JR15 [GURU PERPUSTAKAAN & MEDIA]',
    legacyCodes: ['JK09-GURU-PSS'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pusat Sumber Sekolah (PSS) & Program NILAM',
    jawatanRasmi: 'Guru Perpustakaan dan Media (GPM / NILAM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 2.4.1 & 3.1.2 — Pengurusan Pusat Sumber & NILAM',
    skpmCodeDisplay: 'STANDARD 2.4 • ASPEK 2.4.1',
    skpmStandardTitle: 'STANDARD 2.4 & 3.1: PENGURUSAN PUSAT SUMBER SEKOLAH',
    skpmAspekTitle: 'ASPEK 2.4.1: PENGURUSAN PUSAT SUMBER DAN PEMBUDAYAAN NILAM',
    skpmKualitiStatement: 'Pusat Sumber Sekolah dan program bacaan NILAM diurus secara kondusif dan berimpak tinggi.',
    perincianTugas: 'Mengurus automasi buku PSS, pengawas pusat sumber serta perekodan bacaan NILAM murid.',
    fileRefPrefix: '600-5/1',
  },
  {
    kodMySG: 'JR16 [PENYELARAS PLC & PAK21]',
    legacyCodes: ['JK10-PENYELARAS-PLC'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Komuniti Pembelajaran Profesional (PLC), PAK21 & KBAT',
    jawatanRasmi: 'Penyelaras PLC, PAK21 & KBAT Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.2 & Standard 4 — Peningkatan Kualiti Guru & PdPc',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1 & STANDARD 4: PENGURUSAN PANITIA & PDPC',
    skpmAspekTitle: 'ASPEK 3.1.2.2: PROGRAM PENINGKATAN KUALITI PENGAJARAN GURU (PLC)',
    skpmKualitiStatement: 'Kualiti pengajaran guru dipertingkatkan melalui kitaran PLC, Lesson Study dan Learning Walks.',
    perincianTugas: 'Menyelaras pelaksanaan PLC panitia, perkongsian amalan terbaik PAK21 dan pembudayaan KBAT.',
    fileRefPrefix: '600-3/1',
  },
  {
    kodMySG: 'JR17 [GURU PEMULIHAN & INTERVENSI]',
    legacyCodes: ['PM16-GURU-PEMULIHAN'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pemulihan Khas, Literasi & Numerasi (PLA / LINUS)',
    jawatanRasmi: 'Guru Pemulihan Khas & Penyelaras Intervensi 3M',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.3 — Program Peningkatan Pencapaian Murid',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2.3: PROGRAM PENINGKATAN PENCAPAIAN & INTERVENSI MURID',
    skpmKualitiStatement: 'Program intervensi pemulihan 3M (Membaca, Menulis, Mengira) dilaksanakan secara berfokus.',
    perincianTugas: 'Mengenal pasti murid TP1–TP2, melaksanakan ujian diagnostik dan kelas intervensi berfokus.',
    fileRefPrefix: '600-6/1',
  },
  {
    kodMySG: 'JKPB05-BC [KP BAHASA CINA]',
    legacyCodes: ['PM12-KP-BC'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Cina (BC)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Bahasa Cina',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA BAHASA CINA)',
    skpmKualitiStatement: 'Panitia Bahasa Cina diurus secara sistematik dan terancang.',
    perincianTugas: 'Memimpin Panitia Bahasa Cina, mesyuarat panitia, penyelarasan DSKP/RPT, PCG panitia dan program peningkatan BC.',
    fileRefPrefix: '600-3/BC',
  },
  {
    kodMySG: 'JKPB05-BM [KP BAHASA MELAYU]',
    legacyCodes: ['PM11-KP-BM'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Melayu (BM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Bahasa Melayu',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA BAHASA MELAYU)',
    skpmKualitiStatement: 'Panitia Bahasa Melayu diurus secara profesional bagi melonjakkan penguasaan dwibahasa murid.',
    perincianTugas: 'Memimpin Panitia Bahasa Melayu, mesyuarat panitia, penyelarasan DSKP/RPT, PCG panitia dan program pengukuhan BM.',
    fileRefPrefix: '600-3/BM',
  },
  {
    kodMySG: 'JKPB05-BI [KP BAHASA INGGERIS]',
    legacyCodes: ['PM13-KP-BI', 'JKPB05-BI [KP BAHASA INGGERIS & HIP]'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Bahasa Inggeris (BI)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Bahasa Inggeris',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA BAHASA INGGERIS)',
    skpmKualitiStatement: 'Panitia Bahasa Inggeris dilaksanakan secara menyeluruh mengikut penjajaran CEFR.',
    perincianTugas: 'Memimpin Panitia Bahasa Inggeris, mesyuarat panitia, penyelarasan CEFR/DSKP/RPT dan program peningkatan BI.',
    fileRefPrefix: '600-3/BI',
  },
  {
    kodMySG: 'JKPB05-MT [KP MATEMATIK]',
    legacyCodes: ['PM14-KP-MT'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Matematik (MT)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Matematik',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA MATEMATIK)',
    skpmKualitiStatement: 'Panitia Matematik diurus secara berfokus bagi meningkatkan kemahiran numerasi dan KBAT murid.',
    perincianTugas: 'Memimpin Panitia Matematik, mesyuarat panitia, penyelarasan DSKP/RPT dan intervensi penguasaan fakta asas.',
    fileRefPrefix: '600-3/MT',
  },
  {
    kodMySG: 'JKPB05-SN [KP SAINS]',
    legacyCodes: ['PM15-KP-SN'],
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Sains (SN)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Sains',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA SAINS)',
    skpmKualitiStatement: 'Panitia Sains dan amali makmal diurus secara inkuiri dan terancang.',
    perincianTugas: 'Memimpin Panitia Sains, pengurusan Bilik Sains, pelaksanaan KPS/amali wajib dan perbelanjaan PCG Sains.',
    fileRefPrefix: '600-3/SN',
  },
  {
    kodMySG: 'JKPB05-SEJ [KP SEJARAH]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Sejarah (SEJ)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Sejarah',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA SEJARAH)',
    skpmKualitiStatement: 'Panitia Sejarah dan kajian kes Tahap 2 diurus secara patriotik dan sistematik.',
    perincianTugas: 'Memimpin Panitia Sejarah Tahap 2, pelaksanaan Kajian Kes Sejarah dan sambutan Bulan Kebangsaan.',
    fileRefPrefix: '600-3/SEJ',
  },
  {
    kodMySG: 'JKPB05-RBT [KP RBT]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Reka Bentuk dan Teknologi (RBT)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia RBT',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA RBT)',
    skpmKualitiStatement: 'Panitia RBT dan aktiviti berasaskan projek inovasi murid diurus dengan berkesan.',
    perincianTugas: 'Memimpin Panitia RBT Tahap 2, pengurusan Bengkel RBT, keselamatan alatan dan projek reka bentuk murid.',
    fileRefPrefix: '600-3/RBT',
  },
  {
    kodMySG: 'JKPB05-PJPK [KP PJPK & SEGAK]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Jasmani & Pendidikan Kesihatan (PJPK) / SEGAK',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1 & 3.1.4.1 — Pengurusan Panitia PJPK & Ujian SEGAK',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA PJPK)',
    skpmKualitiStatement: 'Panitia PJPK, stor sukan dan ujian kecergasan SEGAK dilaksanakan mengikut takwim KPM.',
    perincianTugas: 'Memimpin Panitia PJPK, pengurusan Stor Sukan serta pelaksanaan ujian SEGAK dan BMI 5-9T dua kali setahun.',
    fileRefPrefix: '600-3/PJPK',
  },
  {
    kodMySG: 'JKPB05-PSV [KP PENDIDIKAN SENI VISUAL]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Seni Visual (PSV)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia PSV',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA PSV)',
    skpmKualitiStatement: 'Panitia PSV memupuk daya kreativiti dan estetika murid secara terancang.',
    perincianTugas: 'Memimpin Panitia PSV, perolehan bahan seni PCG dan pameran karya seni visual murid.',
    fileRefPrefix: '600-3/PSV',
  },
  {
    kodMySG: 'JKPB05-MZ [KP PENDIDIKAN MUZIK]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Muzik (MZ)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Pendidikan Muzik',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA MUZIK)',
    skpmKualitiStatement: 'Panitia Pendidikan Muzik dan alatan muzik sekolah diurus secara aktif.',
    perincianTugas: 'Memimpin Panitia Pendidikan Muzik, penyelenggaraan alatan muzik dan persembahan kesenian murid.',
    fileRefPrefix: '600-3/MZ',
  },
  {
    kodMySG: 'JKPB05-PAI [KP PENDIDIKAN ISLAM & TASMIK]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Islam (PAI)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Pendidikan Islam & j-QAF',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA PENDIDIKAN ISLAM)',
    skpmKualitiStatement: 'Panitia Pendidikan Islam, Kem Bestari Solat dan Tasmik diurus mengikut garis panduan KPM.',
    perincianTugas: 'Memimpin Panitia Pendidikan Islam (PAI), pelaksanaan Kem Bestari Solat, Tasmik/e-Pelaporan j-QAF dan penghayatan Adab murid Islam.',
    fileRefPrefix: '600-3/PAI',
  },
  {
    kodMySG: 'JKPB05-PM [KP PENDIDIKAN MORAL]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Panitia Mata Pelajaran',
    jawatanRasmi: 'Ketua Panitia Pendidikan Moral (PM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.1–3.1.2.4 — Pengurusan Panitia Pendidikan Moral',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: PENGURUSAN MATA PELAJARAN (PANITIA PENDIDIKAN MORAL)',
    skpmKualitiStatement: 'Panitia Pendidikan Moral menghayati nilai murni dan pembentukan sahsiah murid.',
    perincianTugas: 'Memimpin Panitia Pendidikan Moral (PM), mesyuarat panitia, penyelarasan DSKP/RPT serta program pemupukan nilai murni murid.',
    fileRefPrefix: '600-3/PM',
  },
  {
    kodMySG: 'JKPB12 [PENYELARAS PRASEKOLAH]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pengurusan Prasekolah & Kurikulum Standard Prasekolah Kebangsaan (KSPK)',
    jawatanRasmi: 'Guru Prasekolah & Penyelaras KSPK / SMPK',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.1 & 3.1.2 — Pengurusan Kurikulum Prasekolah',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.1',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM PRASEKOLAH',
    skpmAspekTitle: 'ASPEK 3.1.1: PELAKSANAAN KURIKULUM STANDARD PRASEKOLAH (KSPK)',
    skpmKualitiStatement: 'Kelas Prasekolah diurus secara holistik merangkumi kurikulum KSPK, nutrisi dan pentaksiran IPPK.',
    perincianTugas: 'Mengurus pendaftaran SMPK, pengajaran KSPK, pentaksiran IPPK dan pengurusan makan murid prasekolah.',
    fileRefPrefix: '600-7/1',
  },
  {
    kodMySG: 'JKPB13 [PENYELARAS TRANSISI TAHUN 1]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Program Transisi Tahun 1 (PT2.0)',
    jawatanRasmi: 'Penyelaras Program Transisi Tahun 1',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.1.1 — Program Transisi Murid Tahun 1',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.1',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.1: PELAKSANAAN PROGRAM TRANSISI TAHUN 1',
    skpmKualitiStatement: 'Program Transisi Tahun 1 (Fasa Penyesuaian dan Fasa Kesediaan) dilaksanakan dengan jayanya.',
    perincianTugas: 'Menyelaras modul Fasa Penyesuaian dan Fasa Kesediaan murid Tahun 1 selama 4 minggu pertama sesi.',
    fileRefPrefix: '600-8/1',
  },
  {
    kodMySG: 'JKPB14 [PENYELARAS MBMMBI & DWIBAHASA]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Dasar MBMMBI & Kecemerlangan Bahasa',
    jawatanRasmi: 'Penyelaras Dasar MBMMBI Sekolah',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 3.1.2.2 — Program Kecemerlangan Bahasa (MBMMBI)',
    skpmCodeDisplay: 'STANDARD 3.1 • ASPEK 3.1.2',
    skpmStandardTitle: 'STANDARD 3.1: PENGURUSAN KURIKULUM',
    skpmAspekTitle: 'ASPEK 3.1.2: MEMARTABATKAN BM MEMPERKUKUH BI (MBMMBI)',
    skpmKualitiStatement: 'Program pengukuhan dwibahasa BM dan BI dilaksanakan secara merentas kurikulum.',
    perincianTugas: 'Menyelaras minggu bahasa, sudut pidato/bercerita dan aktiviti galakan pertuturan BM & BI.',
    fileRefPrefix: '600-9/1',
  },
  {
    kodMySG: 'JKPB15 [PENYELARAS PENCERAPAN PDPC & STD 4]',
    pillar: 'KURIKULUM',
    jawatankuasaInduk: 'JK Pencerapan PdPc (SKPM Standard 4) & Semakan Hasil Kerja Murid',
    jawatanRasmi: 'Penyelaras Jadual Pencerapan PdPc & Standard 4',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.1',
    skpmStandardRef: 'SKPM Standard 4.1–4.6 — Pembelajaran dan Pemudahcaraan (PdPc)',
    skpmCodeDisplay: 'STANDARD 4 • ASPEK 4.1–4.6',
    skpmStandardTitle: 'STANDARD 4: PEMBELAJARAN DAN PEMUDAHCARAAN (PDPC)',
    skpmAspekTitle: 'ASPEK 4.1–4.6: GURU SEBAGAI PERANCANG, PENGAWAL, PEMBIMBING, PENDORONG & PENILAI',
    skpmKualitiStatement: 'Pencerapan PdPc Standard 4 dan semakan buku latihan murid dilaksanakan mengikut takwim.',
    perincianTugas: 'Menyediakan jadual pencerapan PdPc Fasa 1 & 2 serta jadual semakan hasil kerja murid.',
    fileRefPrefix: '600-10/1',
  },
];

// -------------------- 3. HAL EHWAL MURID (HEM) (19) --------------------
const HEM_19_PORTFOLIOS: FullMySGPortfolioItem[] = [
  {
    kodMySG: 'JR18 [SU HAL EHWAL MURID]',
    legacyCodes: ['JK17-SU-HEM'],
    pillar: 'HEM',
    jawatankuasaInduk: 'Jawatankuasa Hal Ehwal Murid (JK HEM)',
    jawatanRasmi: 'Setiausaha Hal Ehwal Murid (HEM)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1 — Ketetapan Pelaksanaan Hal Ehwal Murid',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.1: KETETAPAN PELAKSANAAN HAL EHWAL MURID',
    skpmKualitiStatement: 'Pengurusan Hal Ehwal Murid dilaksanakan secara sistematik, menyeluruh dan berfokuskan kebajikan murid.',
    perincianTugas: 'Mengurus Mesyuarat Induk HEM, memantau semua unit di bawah HEM dan penyelarasan dasar keselamatan/kebajikan murid.',
    fileRefPrefix: '700-1/1',
  },
  {
    kodMySG: 'JR19 [KETUA GURU DISIPLIN & SSDM]',
    legacyCodes: ['JK18-GURU-DISIPLIN-SSDM'],
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Lembaga Disiplin Sekolah & Sistem Sahsiah Diri Murid (SSDM)',
    jawatanRasmi: 'Ketua Guru Disiplin & Penyelaras SSDM',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pengurusan Disiplin Murid',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.2',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.2: PENGURUSAN DISIPLIN DAN SAHSIAH MURID (SSDM)',
    skpmKualitiStatement: 'Disiplin dan amalan baik murid diurus secara berhemah melalui perekodan SSDM yang konsisten.',
    perincianTugas: 'Memantau disiplin murid, merekod amalan baik dalam sistem SSDM KPM dan melaksanakan kempen anti-buli.',
    fileRefPrefix: '700-2/1',
  },
  {
    kodMySG: 'JR20 [PENYELARAS PENGAWAS SEKOLAH]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Badan Pengawas & Kepimpinan Murid',
    jawatanRasmi: 'Guru Penasihat Badan Pengawas Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pembangunan Kepimpinan Pengawas',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.2',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.2: PENGURUSAN BADAN PENGAWAS DAN KEPIMPINAN MURID',
    skpmKualitiStatement: 'Kepimpinan pengawas sekolah dibentuk melalui watikah pelantikan dan kursus kepimpinan.',
    perincianTugas: 'Mengurus pemilihan pengawas, Majlis Watikah Pelantikan, jadual bertugas harian dan kem kepimpinan.',
    fileRefPrefix: '700-2/2',
  },
  {
    kodMySG: 'JR21 [PENYELARAS 3K — KESELAMATAN]',
    legacyCodes: ['JK19-PENYELARAS-3K'],
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Program 3K (Kebersihan, Kesihatan & Keselamatan) — Unit Keselamatan',
    jawatanRasmi: 'Penyelaras Program 3K & Sekolah Selamat',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.3.1 — Pengurusan Keselamatan Murid',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.3',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.3: PENGURUSAN KESELAMATAN MURID (SEKOLAH SELAMAT)',
    skpmKualitiStatement: 'Keselamatan murid pergi dan balik sekolah serta latihan kebakaran diurus mengikut SOP.',
    perincianTugas: 'Melaksanakan latihan pengungsian bangunan (kawad kebakaran), penarafan SPKS dan papan tanda keselamatan.',
    fileRefPrefix: '700-3/1',
  },
  {
    kodMySG: 'JR22 [PENYELARAS KESIHATAN & RAWATAN]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Kesihatan, Rawatan Pergigian, Imunisasi & Pencegahan Denggi',
    jawatanRasmi: 'Penyelaras Kesihatan Murid & Bilik Isolasi/Sakit',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.4.1 — Pengurusan Kesihatan Murid',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.4',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.4: PROGRAM DAN PERKHIDMATAN KESIHATAN MURID',
    skpmKualitiStatement: 'Perkhidmatan kesihatan, imunisasi dan pencegahan pembiakan Aedes dilaksanakan secara berkala.',
    perincianTugas: 'Menyelaras lawatan klinik pergigian/kesihatan KKM, rekod e-RKM dan laporan mingguan bebas denggi.',
    fileRefPrefix: '700-4/1',
  },
  {
    kodMySG: 'JR23 [PENYELARAS KEBERSIHAN & KECERIAAN KELAS]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Kebersihan, Keceriaan Kelas & Tandas Bersih',
    jawatanRasmi: 'Penyelaras Pertandingan Kebersihan Kelas & Tandas',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.4.1 & 2.5.2 — Kebersihan & Kondusif',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.4',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.4: PENGURUSAN KEBERSIHAN BILIK DARJAH DAN TANDAS',
    skpmKualitiStatement: 'Amalan kebersihan bilik darjah dan penarafan tandas bersih dibudayakan setiap minggu.',
    perincianTugas: 'Menyelaras jadual bertugas murid di kelas, penilaian kelas terbersih mingguan dan penarafan tandas.',
    fileRefPrefix: '700-4/2',
  },
  {
    kodMySG: 'JR24 [PENYELARAS BANTUAN RMT & PSS]',
    legacyCodes: ['JK20-PENYELARAS-BANTUAN-RMT-KWAMP'],
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Rancangan Makanan Tambahan (RMT) & Program Susu Sekolah (PSS)',
    jawatanRasmi: 'Penyelaras RMT & Program Susu Sekolah',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan Bantuan Pelajaran Murid',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.5',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.5: PENGURUSAN BANTUAN PELAJARAN MURID (RMT & SUSU)',
    skpmKualitiStatement: 'Rancangan Makanan Tambahan (RMT) dan agihan susu diurus mengikut garis panduan KPM.',
    perincianTugas: 'Mengurus pemilihan murid layak RMT, jadual guru bertugas memantau menu RMT dan rekod agihan susu.',
    fileRefPrefix: '700-5/1',
  },
  {
    kodMySG: 'JR25 [PENYELARAS KWAMP, BAP & BIASISWA]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Bantuan KWAMP, Bantuan Awal Persekolahan (BAP) & Kebajikan Murid',
    jawatanRasmi: 'Penyelaras Bantuan KWAMP, BAP & Kebajikan (APDM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan Bantuan Kewangan Murid',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.5',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.5: PENGURUSAN BANTUAN KWAMP, BAP DAN KEBAJIKAN MURID',
    skpmKualitiStatement: 'Permohonan dan agihan bantuan kewangan murid (KWAMP/BAP) diurus secara tepat dan telus.',
    perincianTugas: 'Mengurus pengesahan pendapatan penjaga dalam APDM, permohonan e-Kasih/KWAMP dan agihan BAP.',
    fileRefPrefix: '700-5/2',
  },
  {
    kodMySG: 'JR26 [PENYELARAS SPBT & BOSS]',
    legacyCodes: ['JK21-PENYELARAS-SPBT'],
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Skim Pinjaman Buku Teks (SPBT) & Bilik BOSS',
    jawatanRasmi: 'Guru Penyelaras SPBT / Bilik BOSS',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.5.1 — Pengurusan Skim Pinjaman Buku Teks',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.5',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.5: PENGURUSAN SKIM PINJAMAN BUKU TEKS (SPBT)',
    skpmKualitiStatement: 'Agihan, pemulangan dan pesanan buku teks SPBT diurus dengan cekap tanpa keciciran.',
    perincianTugas: 'Mengurus pesanan eSPBT, borang SPBT-G kelas, pemantauan penjagaan buku teks dan keceriaan Bilik BOSS.',
    fileRefPrefix: '700-6/1',
  },
  {
    kodMySG: 'JR27 [GURU BIMBINGAN & PENYAYANG]',
    legacyCodes: ['JK22-GURU-BIMBINGAN'],
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Bimbingan & Kaunseling, Guru Penyayang & Minda Sihat',
    jawatanRasmi: 'Guru Bimbingan & Penyelaras Program Guru Penyayang',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.6.1 & 3.3.6.2 — Bimbingan & Pentaksiran Psikometrik',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.6',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.6: PERKHIDMATAN BIMBINGAN, KAUNSELING DAN PSIKOMETRIK',
    skpmKualitiStatement: 'Perkhidmatan bimbingan, amalan Guru Penyayang dan pentaksiran psikometrik diurus secara mesra murid.',
    perincianTugas: 'Melaksanakan sambutan kehadiran murid (Guru Penyayang), sambutan hari lahir, saringan Minda Sihat dan IPP2M.',
    fileRefPrefix: '700-7/1',
  },
  {
    kodMySG: 'JR28 [PENYELARAS APDM & KEHADIRAN]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pengurusan Pendaftaran, Rekod APDM & e-Kehadiran Murid',
    jawatanRasmi: 'Penyelaras APDM & Analisis Kehadiran Murid',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1.1 & 5.3.1 — Pengurusan Kehadiran Murid',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3 & 5.3: PENGURUSAN KEHADIRAN DAN SAHSIAH MURID',
    skpmAspekTitle: 'ASPEK 3.3.1 & 5.3.1: PENGURUSAN DATA APDM DAN PURATA KEHADIRAN MURID',
    skpmKualitiStatement: 'Kehadiran harian murid direkod secara tepat dan intervensi sifar ponteng dilaksanakan.',
    perincianTugas: 'Memantau pengisian e-Kehadiran harian sebelum 9:00 pagi, kemas kini profil APDM dan analisis kehadiran bulanan.',
    fileRefPrefix: '700-8/1',
  },
  {
    kodMySG: 'JR29 [PENYELARAS PPDa]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Pendidikan Pencegahan Dadah, Rokok, Vape & Alkohol (PPDa)',
    jawatanRasmi: 'Setiausaha / Penyelaras PPDa Sekolah',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pendidikan Pencegahan Dadah (PPDa)',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.2',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.2: PENDIDIKAN PENCEGAHAN DADAH DAN GAYA HIDUP SIHAT (PPDA)',
    skpmKualitiStatement: 'Kesedaran bahaya dadah, rokok dan vape diterapkan melalui Sudut PPDa dan Mesej 5 Minit.',
    perincianTugas: 'Menyelaras Minggu Anti-Dadah, Mesej 5 Minit PPDa semasa perhimpunan dan Sudut Informasi PPDa.',
    fileRefPrefix: '700-9/1',
  },
  {
    kodMySG: 'GK01 [GURU KELAS TAHUN 1]',
    pillar: 'HEM',
    jawatankuasaInduk: 'Pengurusan Kelas & Kebajikan Murid Tahun 1',
    jawatanRasmi: 'Guru Kelas Tahun 1',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1 & 3.3.2 — Pengurusan Kelas Tahun 1',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID & KELAS',
    skpmAspekTitle: 'ASPEK 3.3.1: PENGURUSAN KEHADIRAN, KEBAJIKAN DAN KECERIAAN TAHUN 1',
    skpmKualitiStatement: 'Pengurusan kelas Tahun 1, rekod APDM dan komunikasi ibu bapa dilaksanakan dengan cemerlang.',
    perincianTugas: 'Mengurus kehadiran harian Tahun 1, profil APDM, agihan SPBT, pelaporan PBD kelas dan keceriaan bilik darjah.',
    fileRefPrefix: '700-GK/T1',
  },
  {
    kodMySG: 'GK02 [GURU KELAS TAHUN 2]',
    pillar: 'HEM',
    jawatankuasaInduk: 'Pengurusan Kelas & Kebajikan Murid Tahun 2',
    jawatanRasmi: 'Guru Kelas Tahun 2',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1 & 3.3.2 — Pengurusan Kelas Tahun 2',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID & KELAS',
    skpmAspekTitle: 'ASPEK 3.3.1: PENGURUSAN KEHADIRAN, KEBAJIKAN DAN KECERIAAN TAHUN 2',
    skpmKualitiStatement: 'Pengurusan kelas Tahun 2, rekod APDM dan kebajikan murid diurus dengan teratur.',
    perincianTugas: 'Mengurus kehadiran harian Tahun 2, profil APDM, agihan SPBT, pelaporan PBD kelas dan keceriaan bilik darjah.',
    fileRefPrefix: '700-GK/T2',
  },
  {
    kodMySG: 'GK03 [GURU KELAS TAHUN 3]',
    pillar: 'HEM',
    jawatankuasaInduk: 'Pengurusan Kelas & Kebajikan Murid Tahun 3',
    jawatanRasmi: 'Guru Kelas Tahun 3',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1 & 3.3.2 — Pengurusan Kelas Tahun 3',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID & KELAS',
    skpmAspekTitle: 'ASPEK 3.3.1: PENGURUSAN KEHADIRAN, KEBAJIKAN DAN KECERIAAN TAHUN 3',
    skpmKualitiStatement: 'Pengurusan kelas Tahun 3, rekod APDM dan kebajikan murid diurus dengan teratur.',
    perincianTugas: 'Mengurus kehadiran harian Tahun 3, profil APDM, agihan SPBT, pelaporan PBD kelas dan keceriaan bilik darjah.',
    fileRefPrefix: '700-GK/T3',
  },
  {
    kodMySG: 'GK04 [GURU KELAS TAHUN 4]',
    pillar: 'HEM',
    jawatankuasaInduk: 'Pengurusan Kelas & Kebajikan Murid Tahun 4',
    jawatanRasmi: 'Guru Kelas Tahun 4',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1 & 3.3.2 — Pengurusan Kelas Tahun 4',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID & KELAS',
    skpmAspekTitle: 'ASPEK 3.3.1: PENGURUSAN KEHADIRAN, KEBAJIKAN DAN PAJSK TAHUN 4',
    skpmKualitiStatement: 'Pengurusan kelas Tahun 4, rekod APDM, PBD/UASA dan PAJSK diurus dengan cekap.',
    perincianTugas: 'Mengurus kehadiran harian Tahun 4, profil APDM, SPBT, slip PBD/UASA serta penyelarasan PAJSK kelas.',
    fileRefPrefix: '700-GK/T4',
  },
  {
    kodMySG: 'GK05 [GURU KELAS TAHUN 5]',
    pillar: 'HEM',
    jawatankuasaInduk: 'Pengurusan Kelas & Kebajikan Murid Tahun 5',
    jawatanRasmi: 'Guru Kelas Tahun 5',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1 & 3.3.2 — Pengurusan Kelas Tahun 5',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID & KELAS',
    skpmAspekTitle: 'ASPEK 3.3.1: PENGURUSAN KEHADIRAN, KEBAJIKAN DAN PAJSK TAHUN 5',
    skpmKualitiStatement: 'Pengurusan kelas Tahun 5, rekod APDM, PBD/UASA dan PAJSK diurus dengan cekap.',
    perincianTugas: 'Mengurus kehadiran harian Tahun 5, profil APDM, SPBT, slip PBD/UASA serta penyelarasan PAJSK kelas.',
    fileRefPrefix: '700-GK/T5',
  },
  {
    kodMySG: 'GK06 [GURU KELAS TAHUN 6]',
    pillar: 'HEM',
    jawatankuasaInduk: 'Pengurusan Kelas, Kebajikan & Transisi Tingkatan 1 Murid Tahun 6',
    jawatanRasmi: 'Guru Kelas Tahun 6',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.1 & 3.3.2 — Pengurusan Kelas Tahun 6',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.1',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID & KELAS',
    skpmAspekTitle: 'ASPEK 3.3.1: PENGURUSAN KELAS TAHUN 6 DAN PENEMPATAN SEKOLAH MENENGAH',
    skpmKualitiStatement: 'Pengurusan kelas Tahun 6 dan urusan penempatan ke Tingkatan 1 (e-Daftar Menengah) diurus sempurna.',
    perincianTugas: 'Mengurus kehadiran Tahun 6, APDM, e-Daftar Menengah, sijil berhenti sekolah, PBD/UASA dan PAJSK.',
    fileRefPrefix: '700-GK/T6',
  },
  {
    kodMySG: 'JR30 [PENYELARAS KELAB PENCEGAHAN JENAYAH]',
    pillar: 'HEM',
    jawatankuasaInduk: 'JK Kelab Pencegahan Jenayah (KPJ) & Kesedaran Sivik',
    jawatanRasmi: 'Guru Penyelaras Kelab Pencegahan Jenayah (KPJ)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.3',
    skpmStandardRef: 'SKPM Standard 3.3.2.1 — Pencegahan Salah Laku & Jenayah',
    skpmCodeDisplay: 'STANDARD 3.3 • ASPEK 3.3.2',
    skpmStandardTitle: 'STANDARD 3.3: PENGURUSAN HAL EHWAL MURID',
    skpmAspekTitle: 'ASPEK 3.3.2: PROGRAM PENCEGAHAN SALAH LAKU DAN HUBUNGAN PPS (POLIS)',
    skpmKualitiStatement: 'Kerjasama bersama Pegawai Perhubungan Sekolah (PPS PDRM) dilaksanakan secara aktif.',
    perincianTugas: 'Menyelaras ceramah kesedaran undang-undang bersama Pegawai Perhubungan Sekolah (PPS) PDRM.',
    fileRefPrefix: '700-10/1',
  },
];

// -------------------- 4. KOKURIKULUM & KOAKADEMIK (16) --------------------
const KOKO_16_PORTFOLIOS: FullMySGPortfolioItem[] = [
  {
    kodMySG: 'JR31 [SU KOKURIKULUM & PAJSK]',
    legacyCodes: ['JK23-SU-KOKURIKULUM'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'Jawatankuasa Kokurikulum Sekolah (JK Koko) & Pentaksiran PAJSK',
    jawatanRasmi: 'Setiausaha Kokurikulum & Penyelaras PAJSK (3.2.1.1 & 3.2.7.1)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.1.1 & 3.2.7.1 — Ketetapan & Pentaksiran PAJSK',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.1 & 3.2.7',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.1 & 3.2.7: KETETAPAN PELAKSANAAN DAN PENTAKSIRAN PAJSK',
    skpmKualitiStatement: 'Pelaksanaan kokurikulum dan pentaksiran PAJSK diurus secara sistematik dan terancang.',
    perincianTugas: 'Menyelaras takwim perjumpaan mingguan (12x setahun), pendaftaran ahli unit dan pengesahan skor PAJSK.',
    fileRefPrefix: '800-1/1',
  },
  {
    kodMySG: 'JR32 [SU SUKAN & 1M1S]',
    legacyCodes: ['JK24-SU-SUKAN'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Pembangunan Sukan Sekolah, Sukan Untuk Semua & 1M1S',
    jawatanRasmi: 'Setiausaha Sukan & Penyelaras 1M1S (3.2.4.1 & 3.2.6.1)',
    tahapBeban: 'BERAT',
    mataBeban: 3,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 & 3.2.6.1 — Sukan Permainan & Sukan Untuk Semua',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.6',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.6: PENGURUSAN SUKAN UNTUK SEMUA (OLAHRAGA / MERENTAS DESA)',
    skpmKualitiStatement: 'Aktiviti Sukan Untuk Semua dan Kejohanan Olahraga Tahunan diurus secara profesional dan terancang.',
    perincianTugas: 'Menyelaras Merentas Desa, Sukantara, Kejohanan Olahraga Tahunan, Hari Sukan Negara dan kontinjen MSS.',
    fileRefPrefix: '800-2/1',
  },
  {
    kodMySG: 'JR33 [PENYELARAS BADAN BERUNIFORM]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Penyelarasan Unit Badan Beruniform (Std 3.2.3.1)',
    jawatanRasmi: 'Penyelaras Badan Beruniform & Perkhemahan Tahunan',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.3.1 & 5.2.2 — Pengurusan Badan Beruniform',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.3',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.3: PENGURUSAN BADAN BERUNIFORM',
    skpmKualitiStatement: 'Badan beruniform diurus secara sistematik dan terancang.',
    perincianTugas: 'Menyelaras aktiviti mingguan Badan Beruniform, ujian lencana dan Kem Kepimpinan/Perkhemahan.',
    fileRefPrefix: '800-3/1',
  },
  {
    kodMySG: 'JR34 [PENYELARAS KELAB & PERSATUAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Penyelarasan Kelab & Persatuan (Std 3.2.2.1)',
    jawatanRasmi: 'Penyelaras Kelab dan Persatuan Sekolah',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.2.1 & 5.2.1 — Pengurusan Kelab dan Persatuan',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.2',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.2: PENGURUSAN KELAB DAN PERSATUAN',
    skpmKualitiStatement: 'Kelab dan persatuan diurus secara sistematik dan terancang.',
    perincianTugas: 'Memantau pelaksanaan 12 perjumpaan Kelab & Persatuan serta penyertaan pertandingan koakademik.',
    fileRefPrefix: '800-4/1',
  },
  {
    kodMySG: 'JR35 [GURU PENASIHAT TUNAS KADET REMAJA SEKOLAH (TKRS)]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'Badan Beruniform: Tunas Kadet Remaja Sekolah (TKRS)',
    jawatanRasmi: 'Ketua Guru Penasihat TKRS (Std 3.2.3.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.3.1 & 5.2.2 — Pengurusan TKRS',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.3',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.3: PENGURUSAN BADAN BERUNIFORM (TKRS)',
    skpmKualitiStatement: 'Aktiviti kawad kaki, ikatan dan kemahiran asas TKRS dilaksanakan mengikut modul KPM.',
    perincianTugas: 'Melaksanakan latihan mingguan TKRS, merekod kehadiran ahli dan menyediakan laporan perjumpaan.',
    fileRefPrefix: '800-3/TKRS',
  },
  {
    kodMySG: 'JR36 [GURU PENASIHAT PENGAKAP / BSMM]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'Badan Beruniform: Persekutuan Pengakap / Bulan Sabit Merah Malaysia (BSMM)',
    jawatanRasmi: 'Ketua Guru Penasihat Pengakap / BSMM (Std 3.2.3.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.3.1 & 5.2.2 — Pengurusan Pengakap / BSMM',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.3',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.3: PENGURUSAN BADAN BERUNIFORM (PENGAKAP / BSMM)',
    skpmKualitiStatement: 'Kemahiran pertolongan cemas dan kepengakapan dilaksanakan secara terancang.',
    perincianTugas: 'Melaksanakan perjumpaan mingguan unit beruniform, latihan pertolongan cemas dan rekod lencana.',
    fileRefPrefix: '800-3/BSMM',
  },
  {
    kodMySG: 'JR37 [GURU PENASIHAT KELAB STEM & ROBOTIK]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'Kelab & Persatuan: Kelab STEM, Inovasi & Robotik',
    jawatanRasmi: 'Ketua Guru Penasihat Kelab STEM (Std 3.2.2.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.2.1 & 5.2.1 — Pengurusan Kelab STEM',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.2',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.2: PENGURUSAN KELAB DAN PERSATUAN (KELAB STEM)',
    skpmKualitiStatement: 'Aktiviti eksperimen mudah, koding dan reka cipta STEM dijalankan secara aktif.',
    perincianTugas: 'Membimbing ahli Kelab STEM dalam projek inovasi sains/matematik dan karnival STEM.',
    fileRefPrefix: '800-4/STEM',
  },
  {
    kodMySG: 'JR38 [GURU PENASIHAT KELAB KEBUDAYAAN & KESENIAN]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'Kelab & Persatuan: Kelab Kebudayaan, Muzik & Kesenian',
    jawatanRasmi: 'Ketua Guru Penasihat Kelab Kebudayaan (Std 3.2.2.1)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.2.1 & 5.2.1 — Pengurusan Kelab Kebudayaan',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.2',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.2: PENGURUSAN KELAB DAN PERSATUAN (KEBUDAYAAN)',
    skpmKualitiStatement: 'Bakat seni tari, nyanyian dan apresiasi budaya murid digilap secara berterusan.',
    perincianTugas: 'Melatih pasukan persembahan kebudayaan sekolah bagi majlis rasmi dan pertandingan.',
    fileRefPrefix: '800-4/SENI',
  },
  {
    kodMySG: 'JR39 [GURU PENASIHAT SUKAN PING PONG & BADMINTON]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'Sukan & Permainan (1M1S): Kelab Ping Pong & Badminton',
    jawatanRasmi: 'Ketua Guru Penasihat & Jurulatih Ping Pong / Badminton (Std 3.2.4.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 & 5.2.3 — Pengurusan Sukan & Permainan',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.4',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.4: PENGURUSAN SUKAN DAN PERMAINAN (PING PONG / BADMINTON)',
    skpmKualitiStatement: 'Latihan kemahiran sukan raket dan pembangunan atlet MSS dilaksanakan secara sistematik.',
    perincianTugas: 'Melatih ahli kelab 1M1S dan pasukan sekolah ke kejohanan MSSD Mukah/Dalat.',
    fileRefPrefix: '800-5/RAKET',
  },
  {
    kodMySG: 'JR40 [GURU PENASIHAT SUKAN BOLA KERANJANG & OLAHRAGA]',
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'Sukan & Permainan (1M1S): Kelab Bola Keranjang & Olahraga',
    jawatanRasmi: 'Ketua Guru Penasihat & Jurulatih Bola Keranjang / Olahraga (Std 3.2.4.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.4.1 & 5.2.3 — Pengurusan Sukan & Permainan',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.4',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.4: PENGURUSAN SUKAN DAN PERMAINAN (BOLA KERANJANG / OLAHRAGA)',
    skpmKualitiStatement: 'Latihan kemahiran bola keranjang dan olahraga dilaksanakan secara terancang.',
    perincianTugas: 'Melatih pasukan bola keranjang dan atlet balapan/padang sekolah ke kejohanan MSSD.',
    fileRefPrefix: '800-5/BOLA',
  },
  {
    kodMySG: 'PM25-BC [PENYELARAS KOAKADEMIK BAHASA CINA]',
    legacyCodes: ['PM25-3.2.5.1-KOAKADEMIK-BC'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik Bahasa Cina (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Cina (BC)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik BC',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.5',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.5: PROGRAM KECEMERLANGAN KOKURIKULUM & KOAKADEMIK (BC)',
    skpmKualitiStatement: 'Latihan intensif peserta koakademik Bahasa Cina (kaligrafi, syarahan, deklamasi sajak) diurus secara profesional.',
    perincianTugas: 'Melatih dan mengiringi wakil sekolah dalam pertandingan Koakademik Bahasa Cina peringkat Daerah/Negeri.',
    fileRefPrefix: '800-6/BC',
  },
  {
    kodMySG: 'PM25-BM [PENYELARAS KOAKADEMIK BAHASA MELAYU]',
    legacyCodes: ['PM25-3.2.5.1-KOAKADEMIK-BM'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik Bahasa Melayu (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Melayu (BM)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik BM',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.5',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.5: PROGRAM KECEMERLANGAN KOKURIKULUM & KOAKADEMIK (BM)',
    skpmKualitiStatement: 'Latihan peserta koakademik Bahasa Melayu (bercerita, pidato, pantun) diurus secara terancang.',
    perincianTugas: 'Melatih dan mengiringi wakil sekolah dalam pertandingan Koakademik Bahasa Melayu.',
    fileRefPrefix: '800-6/BM',
  },
  {
    kodMySG: 'PM25-BI [PENYELARAS KOAKADEMIK BAHASA INGGERIS]',
    legacyCodes: ['PM25-3.2.5.1-KOAKADEMIK-BI'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik Bahasa Inggeris (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Bahasa Inggeris (BI)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik BI',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.5',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.5: PROGRAM KECEMERLANGAN KOKURIKULUM & KOAKADEMIK (BI)',
    skpmKualitiStatement: 'Latihan peserta koakademik Bahasa Inggeris (Storytelling, Public Speaking, Poetry) diurus secara profesional.',
    perincianTugas: 'Melatih dan mengiringi wakil sekolah dalam karnival Koakademik Bahasa Inggeris.',
    fileRefPrefix: '800-6/BI',
  },
  {
    kodMySG: 'PM25-STEM [PENYELARAS KOAKADEMIK STEM]',
    legacyCodes: ['PM25-3.2.5.1-KOAKADEMIK-STEM'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik STEM (Sains, Matematik & RBT)',
    jawatanRasmi: 'Penyelaras Koakademik STEM (Std 3.2.5.1)',
    tahapBeban: 'SEDERHANA',
    mataBeban: 2,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik STEM',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.5',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.5: PROGRAM KECEMERLANGAN KOKURIKULUM & KOAKADEMIK (STEM)',
    skpmKualitiStatement: 'Penyertaan murid dalam kuiz sains, olimpiad matematik dan cabaran STEM diurus secara berfokus.',
    perincianTugas: 'Melatih dan mengurus penyertaan murid dalam Karnival STEM dan pertandingan inovasi.',
    fileRefPrefix: '800-6/STEM',
  },
  {
    kodMySG: 'PM25-SENI [PENYELARAS KOAKADEMIK KESENIAN]',
    legacyCodes: ['PM25-3.2.5.1-KOAKADEMIK-SENI'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik Kesenian & Kebudayaan (Std 3.2.5.1)',
    jawatanRasmi: 'Penyelaras Koakademik Kesenian & Kebudayaan',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik Kesenian',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.5',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.5: PROGRAM KECEMERLANGAN KOKURIKULUM & KESENIAN',
    skpmKualitiStatement: 'Penyertaan murid dalam pertandingan lukisan, nyanyian dan tarian diurus secara terancang.',
    perincianTugas: 'Melatih dan mengurus penyertaan murid dalam pertandingan kesenian dan kebudayaan.',
    fileRefPrefix: '800-6/SENI',
  },
  {
    kodMySG: 'PM25-AGAMA [PENYELARAS KOAKADEMIK PAI & MORAL]',
    legacyCodes: ['PM25-3.2.5.1-KOAKADEMIK-AGAMA'],
    pillar: 'KOKURIKULUM',
    jawatankuasaInduk: 'JK Kecemerlangan Koakademik Pendidikan Islam (MTQ / Adab) & Moral',
    jawatanRasmi: 'Penyelaras Koakademik Pendidikan Islam & Moral (Std 3.2.5.1)',
    tahapBeban: 'RINGAN',
    mataBeban: 1,
    skpmBucket: 'Std 3.2',
    skpmStandardRef: 'SKPM Standard 3.2.5.1 & 5.2.1 — Kecemerlangan Koakademik PAI & Moral',
    skpmCodeDisplay: 'STANDARD 3.2 • ASPEK 3.2.5',
    skpmStandardTitle: 'STANDARD 3.2: PENGURUSAN KOKURIKULUM',
    skpmAspekTitle: 'ASPEK 3.2.5: PROGRAM KECEMERLANGAN KOAKADEMIK (MTQ / ADAB & NILAI)',
    skpmKualitiStatement: 'Penyertaan murid dalam Mahrajan Al-Quran (MTQ) dan koakademik nilai murni diurus dengan rapi.',
    perincianTugas: 'Melatih dan mengiringi peserta MTQ, tilawah, hafazan dan bercerita kisah teladan.',
    fileRefPrefix: '800-6/AGAMA',
  },
];

export const ALL_79_MYSG_PORTFOLIOS: FullMySGPortfolioItem[] = [
  ...OFFICIAL_79_MYSG_PORTFOLIOS,
  ...KURIKULUM_22_PORTFOLIOS,
  ...HEM_19_PORTFOLIOS,
  ...KOKO_16_PORTFOLIOS,
];

// Merge official portfolios with saved/canonical MySG catalog items (`mysg_catalog`)
function hydrate79PortfoliosWithSaved(
  savedItems?: MySGJawatankuasaItem[] | null
): FullMySGPortfolioItem[] {
  const mergedBase = mergeMySGCatalogWithSaved(savedItems);
  const byUniqueCode = new Map<string, MySGJawatankuasaItem>();
  const codeCounts = new Map<string, number>();
  const byTitle = new Map<string, MySGJawatankuasaItem>();
  const byPillarJawatan = new Map<string, MySGJawatankuasaItem>();

  mergedBase.forEach((it) => {
    const codeKey = (it.kodMySG || '').toUpperCase().trim();
    if (codeKey) {
      codeCounts.set(codeKey, (codeCounts.get(codeKey) || 0) + 1);
    }
  });

  mergedBase.forEach((it) => {
    const codeKey = (it.kodMySG || '').toUpperCase().trim();
    if (codeKey && codeCounts.get(codeKey) === 1) {
      byUniqueCode.set(codeKey, it);
    }
    const normTitle = `${it.jawatankuasaInduk}__${it.jawatanRasmi}`.toUpperCase().trim();
    byTitle.set(normTitle, it);
    const pillarJawatanKey = `${it.pillar}__${it.jawatanRasmi}`.toUpperCase().trim();
    byPillarJawatan.set(pillarJawatanKey, it);
  });

  if (Array.isArray(savedItems)) {
    savedItems.forEach((it) => {
      if (!it) return;
      const normTitle = `${it.jawatankuasaInduk || ''}__${it.jawatanRasmi || ''}`.toUpperCase().trim();
      if (!byTitle.has(normTitle)) byTitle.set(normTitle, it);
      const pillarJawatanKey = `${it.pillar || ''}__${it.jawatanRasmi || ''}`.toUpperCase().trim();
      if (!byPillarJawatan.has(pillarJawatanKey)) byPillarJawatan.set(pillarJawatanKey, it);
    });
  }

  const matchedMergedIds = new Set<string>();
  const usedKodKeys = new Set<string>();

  const hydratedDefs: FullMySGPortfolioItem[] = ALL_79_MYSG_PORTFOLIOS.map((def) => {
    let matched = byUniqueCode.get(def.kodMySG.toUpperCase().trim());
    if (!matched && def.legacyCodes) {
      for (const leg of def.legacyCodes) {
        const m = byUniqueCode.get(leg.toUpperCase().trim());
        if (m) {
          matched = m;
          break;
        }
      }
    }
    if (!matched) {
      const normTitle = `${def.jawatankuasaInduk}__${def.jawatanRasmi}`.toUpperCase().trim();
      matched = byTitle.get(normTitle);
    }
    if (!matched) {
      const pillarJawatanKey = `${def.pillar}__${def.jawatanRasmi}`.toUpperCase().trim();
      matched = byPillarJawatan.get(pillarJawatanKey);
    }

    if (matched) {
      if (matched.id) matchedMergedIds.add(matched.id);
      matchedMergedIds.add(`${matched.pillar}__${matched.jawatanRasmi}`.toUpperCase().trim());
    }
    usedKodKeys.add(def.kodMySG.toUpperCase().trim());

    const cleanAhli: MySGAhliItem[] = Array.isArray(matched?.ahliList)
      ? matched!.ahliList!
          .filter((a) => a && (a.teacherId || a.teacherName))
          .map((a) => ({
            teacherId: String(a.teacherId || '').trim(),
            teacherName: String(a.teacherName || '').trim().toUpperCase(),
          }))
      : [];

    return {
      ...def,
      tahapBeban: matched?.tahapBeban || def.tahapBeban,
      mataBeban: matched?.mataBeban ?? def.mataBeban,
      assignedTeacherId: matched?.assignedTeacherId || '',
      assignedTeacherName: matched?.assignedTeacherName || '',
      ahliList: cleanAhli,
      catatan: matched?.catatan ?? def.catatan,
      kokoUnitName: matched?.kokoUnitName,
      kokoGroupId: matched?.kokoGroupId,
      kokoCategory: matched?.kokoCategory,
      kokoSyncedAhliKeys: matched?.kokoSyncedAhliKeys,
      kokoPenasihatBersama: matched?.kokoPenasihatBersama,
    };
  });

  // Include all remaining canonical JR positions from mergedBase (e.g. Penyelaras Perpustakaan, HIP/DLP, TMK, Pegawai Stor, dual Aset & Kokurikulum slots)
  const extraPortfolios: FullMySGPortfolioItem[] = [];
  mergedBase.forEach((it) => {
    const pKey = `${it.pillar}__${it.jawatanRasmi}`.toUpperCase().trim();
    if ((it.id && matchedMergedIds.has(it.id)) || matchedMergedIds.has(pKey)) {
      return;
    }

    let uniqueKod = (it.kodMySG || it.id || it.jawatanRasmi).trim();
    if (usedKodKeys.has(uniqueKod.toUpperCase())) {
      uniqueKod = `${uniqueKod} · ${it.jawatanRasmi}`;
    }
    usedKodKeys.add(uniqueKod.toUpperCase());

    const skpmBucketLabel = it.skpmBucket || 'Std 1 & 2';
    const cleanAhli: MySGAhliItem[] = Array.isArray(it.ahliList)
      ? it.ahliList
          .filter((a) => a && (a.teacherId || a.teacherName))
          .map((a) => ({
            teacherId: String(a.teacherId || '').trim(),
            teacherName: String(a.teacherName || '').trim().toUpperCase(),
          }))
      : [];

    extraPortfolios.push({
      kodMySG: uniqueKod,
      pillar: it.pillar,
      jawatankuasaInduk: it.jawatankuasaInduk,
      jawatanRasmi: it.jawatanRasmi,
      tahapBeban: it.tahapBeban,
      mataBeban: it.mataBeban,
      skpmBucket: skpmBucketLabel,
      skpmStandardRef: it.skpmStandardRef || `SKPM ${skpmBucketLabel} — ${it.jawatankuasaInduk}`,
      skpmCodeDisplay: `${skpmBucketLabel.toUpperCase()} • ${it.pillar}`,
      skpmStandardTitle: `SKPM KUALITI@SEKOLAH (${skpmBucketLabel.toUpperCase()})`,
      skpmAspekTitle: it.jawatankuasaInduk.toUpperCase(),
      skpmKualitiStatement: it.deskripsiTugas || it.skpmStandardRef || it.jawatankuasaInduk,
      perincianTugas: it.deskripsiTugas || it.skpmStandardRef || it.jawatanRasmi,
      fileRefPrefix:
        it.pillar === 'PENTADBIRAN'
          ? '100-1/1'
          : it.pillar === 'KURIKULUM'
          ? '600-1/1'
          : it.pillar === 'HEM'
          ? '700-1/1'
          : '800-1/1',
      assignedTeacherId: it.assignedTeacherId || '',
      assignedTeacherName: it.assignedTeacherName || '',
      ahliList: cleanAhli,
      catatan: it.catatan,
      kokoUnitName: it.kokoUnitName,
      kokoGroupId: it.kokoGroupId,
      kokoCategory: it.kokoCategory,
      kokoSyncedAhliKeys: it.kokoSyncedAhliKeys,
      kokoPenasihatBersama: it.kokoPenasihatBersama,
    });
  });

  return [...hydratedDefs, ...extraPortfolios];
}

// ============================================================================
// SMART FORMALIZER ENGINE (CHINESE / BM KEYWORDS -> SKPM SKOR 4 & PKPA 2/1991)
// ============================================================================
function normalizeChineseAndRoughNotesToBM(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const dict: Array<[RegExp, string]> = [
    [/会议|开会/g, 'mesyuarat penyelarasan'],
    [/老师|教师|全体老师/g, 'semua warga pendidik'],
    [/学生|同学/g, 'murid-murid'],
    [/家长|父母/g, 'ibu bapa dan penjaga'],
    [/比赛|竞赛/g, 'pertandingan kecemerlangan'],
    [/培训|工作坊|讲座/g, 'bengkel pemantapan profesionalisme'],
    [/大扫除|清洁|卫生/g, 'gotong-royong kebersihan dan keceriaan 3K'],
    [/阅读|读书/g, 'pembudayaan galakan membaca NILAM'],
    [/安全|演习|防火/g, 'latihan kesiapsiagaan keselamatan dan pengungsian bangunan'],
    [/考试|评估|测验/g, 'pentaksiran UASA dan PBD'],
    [/辅导|关怀/g, 'program bimbingan dan amalan Guru Penyayang'],
    [/运动|体育/g, 'aktiviti kecergasan Sukan Untuk Semua (1M1S)'],
    [/颁奖|奖励/g, 'penyampaian sijil penghargaan dan pengiktirafan'],
    [/讨论|商讨/g, 'perbincangan terperinci'],
    [/准备|筹备/g, 'persiapan rapi jawatankuasa kerja'],
    [/完成|顺利|成功/g, 'dilaksanakan dengan lancar serta mencapai sasaran KPI'],
    [/改进|提升|加强/g, 'penambahbaikan berterusan (CQI) dilaksanakan'],
  ];

  return raw
    .split(/[\n;•]+/)
    .map((line) => {
      let s = line.trim();
      if (!s) return '';
      dict.forEach(([re, rep]) => {
        s = s.replace(re, ` ${rep} `);
      });
      s = s.replace(/\s+/g, ' ').trim();
      return s;
    })
    .filter(Boolean);
}

function autoDraftOPRSkor4(params: {
  programTitle: string;
  portfolio: FullMySGPortfolioItem;
  sasaran: string;
  tempat: string;
  rawNotes: string;
  tarikh?: string;
  masa?: string;
  academicYear?: string;
  standardGroup?: string;
  subStandardCode?: string;
  subStandardTitle?: string;
  kualitiStatement?: string;
  sokonganStandards?: Array<{
    standardGroup: string;
    subStandardCode: string;
    subStandardTitle: string;
  }>;
}): {
  objektif: string[];
  pengisian: string[];
  impak: string[];
  refleksi: string[];
} {
  const {
    programTitle,
    portfolio,
    sasaran,
    tempat,
    rawNotes,
    tarikh,
    masa,
    academicYear,
    standardGroup,
    subStandardCode,
    subStandardTitle,
    kualitiStatement,
    sokonganStandards = [],
  } = params;

  const titleClean = (programTitle || portfolio.jawatankuasaInduk).toUpperCase();
  const targetClean = (sasaran || 'warga sekolah').trim();
  const venueClean = (tempat || 'kawasan sekolah').trim();
  const primaryCode = subStandardCode
    ? `${standardGroup ? `${standardGroup} • ` : ''}${subStandardCode}`
    : portfolio.skpmCodeDisplay;
  const primaryLabel = subStandardTitle
    ? `${primaryCode} (${subStandardTitle})`
    : primaryCode;
  const qualityText = (kualitiStatement || portfolio.skpmKualitiStatement || '').trim();
  const sokonganCodes = sokonganStandards
    .map((s) => `${s.standardGroup} • ${s.subStandardCode}`)
    .filter(Boolean);
  const convertedNotes = normalizeChineseAndRoughNotesToBM(rawNotes);
  const whenParts = [
    tarikh ? `pada ${tarikh}` : '',
    masa ? `(${masa})` : '',
    academicYear ? `bagi sesi akademik ${academicYear}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const objektif = [
    `Memastikan pelaksanaan "${titleClean}" di bawah ${portfolio.jawatankuasaInduk} diurus secara sistematik, terancang dan menepati ${primaryLabel}.`,
    convertedNotes.length > 0
      ? `Melaksanakan fokus utama berkaitan ${convertedNotes.slice(0, 2).join(' serta ')} melibatkan ${targetClean}.`
      : `Meningkatkan penglibatan aktif serta kemenjadian ${targetClean} selaras dengan pernyataan kualiti SKPM Kualiti@Sekolah.`,
  ];
  if (sokonganCodes.length > 0) {
    objektif.push(
      `Menyokong pematuhan evidens merentas ${sokonganCodes.join(' dan ')} secara menyeluruh.`
    );
  }

  const pengisian: string[] = [
    `Program dilaksanakan ${whenParts ? `${whenParts} ` : ''}bertempat di ${venueClean} dengan penglibatan ${targetClean}.`.replace(/\s+/g, ' '),
    `Taklimat hala tuju dan penyelarasan gerak kerja diselaraskan oleh ${portfolio.jawatanRasmi} bagi memenuhi kriteria ${primaryCode}.`,
  ];
  convertedNotes.forEach((n) => {
    const clean = n.replace(/^[•\-*]\s*/, '').trim();
    if (!clean) return;
    pengisian.push(
      clean.charAt(0).toUpperCase() +
        clean.slice(1) +
        (clean.endsWith('.') ? '' : '.')
    );
  });
  if (convertedNotes.length === 0) {
    pengisian.push(
      `Pelaksanaan aktiviti berfokus, semakan rekod serta pendokumentasian evidens ${primaryCode} dijalankan mengikut garis panduan KPM.`
    );
  }

  const impak = [
    `Objektif program berjaya dicapai dengan penglibatan aktif ${targetClean} serta menepati piawaian Skor 4 bagi ${primaryCode}.`,
    qualityText ||
      `Pelaksanaan ${portfolio.jawatankuasaInduk} dapat diperkukuhkan secara terancang dan berkesan.`,
  ];
  if (sokonganCodes.length > 0) {
    impak.push(
      `Turut menyumbang evidens sokongan bagi ${sokonganCodes.join(' dan ')}.`
    );
  }

  const refleksi = [
    `Kekuatan: Kerjasama erat antara ${portfolio.jawatanRasmi}, ${targetClean} dan pentadbir sekolah melancarkan pelaksanaan di ${venueClean}.`,
    convertedNotes.length > 0
      ? `Refleksi: Butiran pelaksanaan (${convertedNotes[0].replace(/\.$/, '')}) telah direkodkan sebagai evidens rasmi ${primaryCode}.`
      : `Refleksi: Pelaksanaan menepati perancangan semasa dan dokumentasi evidens dikemas kini.`,
    `Tindakan Susulan: Pemantauan berkala serta penambahbaikan berterusan (CQI) diteruskan bagi mengekalkan kualiti Skor 4 SKPM.`,
  ];

  return {
    objektif: objektif.slice(0, 3),
    pengisian: pengisian.slice(0, 4),
    impak: impak.slice(0, 3),
    refleksi: refleksi.slice(0, 3),
  };
}

export interface MinitPKPAAgendaItem {
  id: string;
  bil: string;
  title: string;
  rawKeywords: string;
  formalText: string;
  tindakan: string;
  statusMaklumBalas: string;
}

export function renumberMinitAgendaItems(items: MinitPKPAAgendaItem[]): MinitPKPAAgendaItem[] {
  return items.map((item, idx) => {
    const newBilBase = String(idx + 1);
    const newBil = `${newBilBase}.0`;
    const updatedFormal = item.formalText
      ? item.formalText.replace(/^(\d+)\.(\d+)\b/gm, `${newBilBase}.$2`)
      : '';
    return {
      ...item,
      bil: newBil,
      formalText: updatedFormal,
    };
  });
}

export function buildMinitAgendaItemsFromFokusList(
  portfolio: FullMySGPortfolioItem,
  sessionBadge: string,
  rawFokusItems: string[]
): MinitPKPAAgendaItem[] {
  const fokusList =
    rawFokusItems.length > 0
      ? rawFokusItems
      : [
          `Penyelarasan Takwim Tahunan & Ketetapan Pelaksanaan ${portfolio.jawatankuasaInduk} Sesi ${sessionBadge}`,
          `Semakan Sasaran KPI, Pelan Strategik Organisasi (PSO) & Agihan Tugas (${portfolio.kodMySG})`,
          `Penyelarasan Pengumpulan Evidens One Page Report (OPR) bagi ${portfolio.skpmCodeDisplay}`,
          `Pengurusan Peruntukan Kewangan / PCG, Bahan Bantu Mengajar & Dokumentasi Fail Induk`,
        ];

  const baseOpening: MinitPKPAAgendaItem[] = [
    {
      id: 'ag-1',
      bil: '1.0',
      title: 'Perutusan Pengerusi',
      rawKeywords: `Ucapan alu-aluan Pengerusi & ketetapan ${portfolio.jawatankuasaInduk}`,
      formalText: `1.1 Pengerusi mengucapkan ribuan terima kasih atas kehadiran semua ahli mesyuarat ${portfolio.jawatankuasaInduk}.\n1.2 Pengerusi menegaskan pematuhan garis panduan KPM dan sasaran Skor 4 SKPM Kualiti@Sekolah (${portfolio.skpmCodeDisplay}).`,
      tindakan: 'Makluman',
      statusMaklumBalas: 'Telah diambil maklum oleh semua ahli.',
    },
    {
      id: 'ag-2',
      bil: '2.0',
      title: 'Pengesahan Minit Mesyuarat Yang Lalu',
      rawKeywords: 'Disahkan tanpa pindaan sebulat suara',
      formalText: `2.1 Minit mesyuarat yang lalu telah dibentangkan dan disahkan tanpa pindaan atas cadangan dan sokongan sebulat suara ahli mesyuarat.`,
      tindakan: 'Makluman',
      statusMaklumBalas: 'Minit lepas telah disahkan.',
    },
    {
      id: 'ag-3',
      bil: '3.0',
      title: 'Perkara-perkara Berbangkit',
      rawKeywords: 'Maklum balas PKPA Bil. 2/1991 telah diambil tindakan',
      formalText: `3.1 Semua perkara berbangkit daripada mesyuarat yang lalu telah diambil tindakan sewajarnya mengikut Borang Maklum Balas PKPA Bil. 2/1991.`,
      tindakan: portfolio.jawatanRasmi,
      statusMaklumBalas: 'Tindakan berbangkit telah selesai 100%.',
    },
    {
      id: 'ag-4',
      bil: '4.0',
      title: 'Fokus / Perbincangan Utama Mesyuarat',
      rawKeywords: `Pembentangan & perbincangan ${fokusList.length} agenda fokus utama ${portfolio.jawatankuasaInduk} Sesi ${sessionBadge}`,
      formalText: `4.1 Mesyuarat beralih kepada sesi pembentangan dan perbincangan ${fokusList.length} agenda fokus utama ${portfolio.jawatankuasaInduk} bagi Sesi ${sessionBadge} seperti yang diperincikan dalam perkara 5.0 hingga ${4 + fokusList.length}.0 di bawah.`,
      tindakan: 'Makluman',
      statusMaklumBalas: 'Telah diambil maklum.',
    },
  ];

  const expandedFokusCards: MinitPKPAAgendaItem[] = fokusList.map((fItem, idx) => {
    const num = 5 + idx;
    return {
      id: `ag-fokus-${idx + 1}`,
      bil: `${num}.0`,
      title: fItem,
      rawKeywords: `Perbincangan & ketetapan pelaksanaan: ${fItem}`,
      formalText: `${num}.1 Mesyuarat membincangkan secara terperinci perkara "${fItem}" dan memutuskan agar pelaksanaan dijalankan mengikut takwim Sesi ${sessionBadge} serta didokumentasikan melalui Poster OPR SKPM (${portfolio.skpmCodeDisplay}).`,
      tindakan: 'Penyelaras & Semua AJK',
      statusMaklumBalas: 'Pelaksanaan program sedang berjalan mengikut jadual.',
    };
  });

  const halLainNum = 5 + fokusList.length;
  const penutupNum = 6 + fokusList.length;

  const closingItems: MinitPKPAAgendaItem[] = [
    {
      id: `ag-hal-lain`,
      bil: `${halLainNum}.0`,
      title: 'Hal-hal Lain',
      rawKeywords: 'Penyelarasan dokumentasi fail & tarikh akhir OPR',
      formalText: `${halLainNum}.1 Pengerusi mengingatkan semua ahli agar melengkapkan pelaporan OPR dan fail unit dalam tempoh 7 hari bekerja selepas program selesai.`,
      tindakan: 'Semua Ahli Jawatankuasa',
      statusMaklumBalas: 'Pemantauan berterusan oleh Setiausaha.',
    },
    {
      id: `ag-penutup`,
      bil: `${penutupNum}.0`,
      title: 'Penutup',
      rawKeywords: 'Mesyuarat ditangguhkan dengan ucapan terima kasih',
      formalText: `${penutupNum}.1 Mesyuarat ditangguhkan dengan ucapan terima kasih daripada Pengerusi.`,
      tindakan: 'Makluman',
      statusMaklumBalas: '-',
    },
  ];

  return [...baseOpening, ...expandedFokusCards, ...closingItems];
}

function defaultMinitAgendaItems(
  portfolio: FullMySGPortfolioItem,
  academicYear: string
): MinitPKPAAgendaItem[] {
  return buildMinitAgendaItemsFromFokusList(portfolio, academicYear, []);
}

function formalizeSinglePKPAItem(
  item: MinitPKPAAgendaItem,
  portfolio: FullMySGPortfolioItem,
  idx: number
): MinitPKPAAgendaItem {
  const cleanLines = normalizeChineseAndRoughNotesToBM(item.rawKeywords || item.title);
  const paraBase = item.bil.replace(/\.0$/, '') || String(idx + 1);
  if (cleanLines.length === 0) {
    return item;
  }
  const isPenutup = /^penutup|penangguhan/i.test(item.title.trim());
  const isHalLain = /^hal[- ]?hal\s+lain/i.test(item.title.trim());
  const isFokusIntro =
    idx === 3 && /^fokus\s*\/\s*perbincangan\s+utama/i.test(item.title.trim());

  const paragraphs = cleanLines.map((line, subIdx) => {
    const cap = line.charAt(0).toUpperCase() + line.slice(1);
    if (idx === 0) {
      return `${paraBase}.${subIdx + 1} Pengerusi memaklumkan bahawa ${cap.toLowerCase()} perlu diberi perhatian utama oleh semua ahli ${portfolio.jawatankuasaInduk}.`;
    }
    if (isPenutup) {
      return `${paraBase}.${subIdx + 1} Mesyuarat ditangguhkan dengan ucapan terima kasih daripada Pengerusi (${cap}).`;
    }
    return `${paraBase}.${subIdx + 1} Mesyuarat membincangkan perkara berkaitan "${item.title}" (${cap}) dan memutuskan agar tindakan penyelarasan dilaksanakan mengikut ketetapan ${portfolio.skpmCodeDisplay}.`;
  });

  const defaultTindakan =
    idx === 0 || idx === 1 || isFokusIntro || isPenutup
      ? 'Makluman'
      : isHalLain
      ? 'Semua Ahli Jawatankuasa'
      : 'Penyelaras & Semua AJK';

  return {
    ...item,
    formalText: paragraphs.join('\n'),
    tindakan: item.tindakan && item.tindakan.trim() ? item.tindakan : defaultTindakan,
    statusMaklumBalas:
      item.statusMaklumBalas && item.statusMaklumBalas.trim() && item.statusMaklumBalas !== '-'
        ? item.statusMaklumBalas
        : defaultTindakan === 'Makluman'
        ? '-'
        : 'Tindakan sedang diambil oleh pegawai bertanggungjawab mengikut jadual.',
  };
}

// ============================================================================
// SMART DUAL-CRITERIA SESSION CLASSIFIER (TAJUK + AGENDA + TARIKH)
// ============================================================================
export function resolveDocumentSessions(params: {
  title?: string;
  agendaText?: string;
  tarikh?: string;
  savedAcademicYear?: string;
  savedAcademicYears?: string[];
  fallbackYear?: string;
}): {
  primaryYear: string;
  academicYears: string[];
  badgeLabel: string;
} {
  const extractYears = (text?: string): string[] => {
    if (!text) return [];
    const matches = String(text).match(/\b(202[5-9]|203[0-5])\b/g);
    return matches ? Array.from(new Set(matches)) : [];
  };

  const titleYears = extractYears(params.title);
  const agendaYears = extractYears(params.agendaText);
  const combinedExplicit = Array.from(new Set([...titleYears, ...agendaYears])).sort();

  // Rule 1: If title or agenda explicitly mentions 4-digit year(s) (e.g. "3/2026" + "Perancangan Tahun 2027")
  if (combinedExplicit.length > 0) {
    const primaryYear = titleYears[0] || combinedExplicit[0];
    const allYears = Array.from(
      new Set([
        ...combinedExplicit,
        ...(Array.isArray(params.savedAcademicYears) ? params.savedAcademicYears : []),
      ])
    )
      .filter((y) => /^20[23]\d$/.test(y))
      .sort();
    const finalYears = allYears.length > 0 ? allYears : [primaryYear];
    return {
      primaryYear,
      academicYears: finalYears,
      badgeLabel: `Sesi ${finalYears.join(' & ')}`,
    };
  }

  // Rule 2: Secondary Fallback — extract 4-digit year from `tarikh` (`YYYY-MM-DD`) or `savedAcademicYear`
  const tarikhYearMatch = String(params.tarikh || '').match(/\b(202[5-9]|203[0-5])\b/);
  const tarikhYear = tarikhYearMatch ? tarikhYearMatch[1] : '';
  const savedYrClean = String(params.savedAcademicYear || '').slice(0, 4);
  const fallback =
    tarikhYear ||
    (/^20[23]\d$/.test(savedYrClean) ? savedYrClean : '') ||
    String(params.fallbackYear || '2026').slice(0, 4);

  const savedMulti = Array.isArray(params.savedAcademicYears)
    ? params.savedAcademicYears.filter((y) => /^20[23]\d$/.test(String(y)))
    : [];
  const mergedFallback = Array.from(new Set([fallback, ...savedMulti])).sort();

  return {
    primaryYear: fallback,
    academicYears: mergedFallback,
    badgeLabel: `Sesi ${mergedFallback.join(' & ')}`,
  };
}

/**
 * Sanitize raw agenda/fokus text so ONLY clean, one-topic-per-line discussion items remain.
 * Strips out leading metadata prefixes ("Jawatankuasa ... · Masa: ... · Tempat: ... Agenda Fokus:"),
 * splits by newline or "|", strips leading numbers/bullets ("2.4", "4.1", "•"), and removes
 * mandatory/wajib agenda headings ("Perutusan Pengerusi", "Pengesahan Minit", "Perkara Berbangkit",
 * "Hal-hal Lain", "Penutup").
 */
export function cleanFokusAgendaLines(rawInput: string | string[] | undefined): string[] {
  if (!rawInput) return [];
  const rawCombined = Array.isArray(rawInput) ? rawInput.join('\n') : String(rawInput);

  // Strip leading metadata prefix up to "Agenda Fokus:" or "Fokus Mesyuarat:" if present
  const strippedPrefix = rawCombined
    .replace(
      /^[\s\S]*?(?:Agenda\s*Fokus|Fokus\s*Mesyuarat|Fokus\s*\/\s*Perbincangan\s*Utama(?:\s*Mesyuarat)?)\s*:\s*/i,
      ''
    )
    .replace(/Jawatankuasa[^|\n]*·\s*Masa\s*:[^|\n]*·\s*Tempat\s*:[^|\n.]*[.\s]*/gi, '');

  const segments = strippedPrefix
    .split(/\r?\n|\|/g)
    .map((s) => s.trim())
    .filter(Boolean);

  const wajibRegex =
    /^(?:perutusan\s+pengerusi|pengesahan\s+minit(?:\s+mesyuarat(?:\s+yang\s+lalu|\s+lepas)?)?|perkara[- ]?perkara\s+berbangkit|perkara\s+berbangkit|fokus\s*\/\s*perbincangan\s+utama(?:\s+mesyuarat)?\s*:?|perbincangan\s+utama(?:\s+mesyuarat)?\s*:?|hal[- ]?hal\s+lain|penutup|ucapan\s+penangguhan)$/i;

  const metadataLineRegex =
    /^(?:jawatankuasa|tarikh|masa|tempat|pengerusi|ruj\.?\s*kami|sasaran)\s*:/i;

  const cleaned: string[] = [];
  const seen = new Set<string>();

  for (const seg of segments) {
    let line = seg
      .replace(/Jawatankuasa[^·]*·\s*Masa\s*:[^·]*·\s*Tempat\s*:[^.]*\.\s*/gi, '')
      .replace(/^[\s•\-*–—]+/, '')
      .replace(/^\d+(?:\.\d+)*[.)]?\s+/, '')
      .replace(/^[\s•\-*–—]+/, '')
      .trim();

    if (!line) continue;
    if (wajibRegex.test(line)) continue;
    if (metadataLineRegex.test(line)) continue;
    if (/^·\s*(?:Masa|Tempat|Tarikh)\s*:/i.test(line)) continue;

    const key = line.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(line);
    }
  }

  return cleaned;
}

export function cleanFokusAgendaText(rawInput: string | string[] | undefined): string {
  return cleanFokusAgendaLines(rawInput).join('\n');
}

function parseMinitAgendaItemsFromSavedDoc(
  d: AISetiausahaDocument,
  portfolio: FullMySGPortfolioItem,
  academicYear: string
): MinitPKPAAgendaItem[] {
  // 1. Try parsing JSON from `d.rawNotes`
  if (typeof d.rawNotes === 'string' && d.rawNotes.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(d.rawNotes);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((it: any, idx: number) => ({
          id: String(it.id || `ag-${idx + 1}`),
          bil: String(it.bil || `${idx + 1}.0`),
          title: String(it.title || `Agenda ${idx + 1}`),
          rawKeywords: String(it.rawKeywords || ''),
          formalText: String(it.formalText || it.text || ''),
          tindakan: String(it.tindakan || 'Makluman'),
          statusMaklumBalas: String(
            it.statusMaklumBalas ||
              (String(it.tindakan || '').toLowerCase() === 'makluman'
                ? '-'
                : 'Tindakan sedang diambil mengikut ketetapan mesyuarat.')
          ),
        }));
      }
    } catch {
      // Fall through to agendaList parser
    }
  }

  // 2. Fallback: reconstruct from `d.agendaList` if present
  if (Array.isArray(d.agendaList) && d.agendaList.length > 0) {
    return d.agendaList.map((rawLine, idx) => {
      const line = String(rawLine || '').trim();
      const match = /^(\d+(?:\.\d+)?)\s+([^:]+):\s*([\s\S]*)$/.exec(line);
      if (match) {
        const bil = match[1];
        const title = match[2].trim();
        const formalText = match[3].trim();
        const isMakluman = idx === 0 || idx === 1 || idx === d.agendaList!.length - 1;
        return {
          id: `ag-${idx + 1}`,
          bil,
          title,
          rawKeywords: title,
          formalText,
          tindakan: isMakluman ? 'Makluman' : 'Penyelaras & Semua AJK',
          statusMaklumBalas: isMakluman
            ? '-'
            : 'Tindakan sedang dilaksanakan mengikut ketetapan PKPA Bil. 2/1991.',
        };
      }
      return {
        id: `ag-${idx + 1}`,
        bil: `${idx + 1}.0`,
        title: `Perkara ${idx + 1}`,
        rawKeywords: line,
        formalText: line,
        tindakan: idx === 0 ? 'Makluman' : 'Semua AJK',
        statusMaklumBalas: idx === 0 ? '-' : 'Dalam tindakan.',
      };
    });
  }

  // 3. Default PKPA agenda items
  return defaultMinitAgendaItems(portfolio, academicYear);
}

type AISetiausahaTab = 'OPR' | 'MEMO' | 'MINIT' | 'LANTIKAN' | 'SIJIL';

interface Props {
  currentUser: UserProfile;
  schoolSettings?: SchoolSettings | null;
  externalPrefill?: SetiausahaExternalPrefill | null;
  onClearExternalPrefill?: () => void;
  modularMode?: boolean;
  initialTab?: AISetiausahaTab;
  jumpToken?: number;
  onBackToMainDashboard?: () => void;
  parentModuleLabel?: string;
  onBackToParentModule?: () => void;
}

export const AISetiausahaHub: React.FC<Props> = ({
  currentUser,
  schoolSettings,
  externalPrefill,
  onClearExternalPrefill,
  modularMode = false,
  initialTab,
  jumpToken = 0,
  onBackToMainDashboard,
  parentModuleLabel,
  onBackToParentModule,
}) => {
  const { schoolCode: activeSchoolCode, schoolName, schoolLogo: tenantSchoolLogo } = useSchoolTenant();
  const effectiveSchoolCode = activeSchoolCode || 'YCC3404';
  const effectiveSchoolName =
    schoolSettings?.schoolName || schoolName || 'SJK (C) CHUNG HUA BALINGIAN';
  const effectiveSchoolLogo =
    schoolSettings?.schoolLogo || (schoolSettings as any)?.logoUrl || tenantSchoolLogo || '';
  // Active sub-module tab
  const [activeTab, setActiveTab] = useState<AISetiausahaTab>(initialTab || 'OPR');
  const [showModuleHub, setShowModuleHub] = useState<boolean>(
    Boolean(modularMode && !externalPrefill && !initialTab)
  );

  // Academic Session (2026 / 2027 / 2028+)
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>('2026');
  const [availableYears, setAvailableYears] = useState<string[]>(['2026', '2027', '2028']);
  const [showNewYearInput, setShowNewYearInput] = useState<boolean>(false);
  const [newYearStr, setNewYearStr] = useState<string>('');
  const [archiveSessionScope, setArchiveSessionScope] = useState<'CURRENT' | 'ALL'>('CURRENT');

  // 2-Level Structured Selector state (Level 1 Pillar -> Level 2 Jawatankuasa / Unit)
  const [selectedPillar, setSelectedPillar] = useState<MySGPillar>('KURIKULUM');
  const [selectedKodMySG, setSelectedKodMySG] = useState<string>('JR12 [SU KURIKULUM]');

  // Hydrated 79 MySG Portfolios & Personnel Roster
  const [portfolios, setPortfolios] = useState<FullMySGPortfolioItem[]>(() =>
    hydrate79PortfoliosWithSaved(null)
  );
  const [personnel, setPersonnel] = useState<PersonnelProfile[]>([]);
  const [rawSchoolDocs, setRawSchoolDocs] = useState<AISetiausahaDocument[]>([]);
  const [maklumanMeetings, setMaklumanMeetings] = useState<AISetiausahaDocument[]>([]);
  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [showArchiveDrawer, setShowArchiveDrawer] = useState<boolean>(false);
  const [sppkModalData, setSppkModalData] = useState<SPPKInitialData | null>(null);

  // Requirement 1: Resolve `principalName` dynamically from real `personnel` loaded from Firestore (NO hardcoded fake name)
  const principalName = useMemo(() => {
    const matchedFromPersonnel = personnel.find((p) => {
      const cat = String((p as any).category || '').trim().toUpperCase();
      const sub = String((p as any).subRole || '').trim().toUpperCase();
      const pos = String((p as any).position || (p as any).role || '').trim();
      return (
        cat === 'PRINCIPAL' ||
        sub === 'GB' ||
        /\bGURU\s+BESAR\b|^GB$/i.test(pos)
      );
    });
    if (matchedFromPersonnel?.name) {
      return String(matchedFromPersonnel.name).trim().toUpperCase();
    }
    const settingsPrincipal = String((schoolSettings as any)?.principalName || '').trim();
    if (settingsPrincipal) {
      return settingsPrincipal.toUpperCase();
    }
    if (String(currentUser?.role || '').toUpperCase() === 'PRINCIPAL' && currentUser?.name) {
      return String(currentUser.name).trim().toUpperCase();
    }
    return 'GURU BESAR';
  }, [personnel, schoolSettings, currentUser]);

  // -------------------- TAB 1: OPR PINTAR SKPM STATE --------------------
  const [linkedKawalanProgramId, setLinkedKawalanProgramId] = useState<string>('');
  const [skpmRadarFilter, setSkpmRadarFilter] = useState<string>('Semua');
  const [oprStandardGroup, setOprStandardGroup] = useState<SkasStandardGroupKey>('Std 3.1');
  const [oprSubStandardCode, setOprSubStandardCode] = useState<string>('3.1.1.1');
  const [oprSokonganStandards, setOprSokonganStandards] = useState<
    Array<{ standardGroup: SkasStandardGroupKey; subStandardCode: string }>
  >([]);
  const [oprDocId, setOprDocId] = useState<string>('');
  const [oprTitle, setOprTitle] = useState<string>(
    'MESYUARAT & BENGKEL PENYELARASAN JAWATANKUASA KURIKULUM SEKOLAH (JKS)'
  );
  const [oprTarikh, setOprTarikh] = useState<string>(new Date().toISOString().slice(0, 10));
  const [oprMasa, setOprMasa] = useState<string>('02:00 petang – 04:30 petang');
  const [oprTempat, setOprTempat] = useState<string>('Bilik Mesyuarat Utama');
  const [oprSasaran, setOprSasaran] = useState<string>('Semua Guru & Ahli Jawatankuasa');
  const [oprRawNotes, setOprRawNotes] = useState<string>(
    'Penyelarasan DSKP, RPT, PBD/UASA serta peningkatan kualiti PdPc Standard 4.'
  );
  const [oprObjektifText, setOprObjektifText] = useState<string>(
    'Memastikan pelaksanaan kurikulum sekolah diurus secara sistematik, terancang dan mematuhi ketetapan STANDARD 3.1 • ASPEK 3.1.1.\nMeningkatkan penglibatan aktif serta kemenjadian warga sekolah selaras dengan pernyataan kualiti SKPM Kualiti@Sekolah.'
  );
  const [oprPengisianText, setOprPengisianText] = useState<string>(
    'Taklimat hala tuju dan penyelarasan gerak kerja oleh Setiausaha Kurikulum Sekolah.\nPembentangan analisis PBD & UASA serta penyelarasan RPT/RPH mengikut garis panduan KPM.'
  );
  const [oprImpakText, setOprImpakText] = useState<string>(
    '100% objektif program tercapai dengan penglibatan aktif semua guru serta mematuhi piawaian Skor 4 (STANDARD 3.1 • ASPEK 3.1.1).\nPelaksanaan kurikulum diurus secara sistematik dan terancang mengikut dasar KPM.'
  );
  const [oprRefleksiText, setOprRefleksiText] = useState<string>(
    'Kekuatan: Kerjasama erat antara Penyelaras, Ketua Panitia dan Ahli Jawatankuasa melancarkan perjalanan program.\nTindakan Susulan: Pemantauan berkala dan dokumentasi evidens diteruskan bagi mengekalkan kualiti Skor 4 SKPM.'
  );
  const [oprPhotos, setOprPhotos] = useState<string[]>(['', '', '']);
  const [oprPreparedBy, setOprPreparedBy] = useState<string>('');
  const [oprPreparedTitle, setOprPreparedTitle] = useState<string>('');
  const [oprDraftNotice, setOprDraftNotice] = useState<string>('');

  // -------------------- TAB 2: MEMO MESYUARAT STATE --------------------
  const [memoDocId, setMemoDocId] = useState<string>('');
  const [memoTitle, setMemoTitle] = useState<string>(
    'MESYUARAT JAWATANKUASA KURIKULUM SEKOLAH (JKS) BIL. 1/2026'
  );
  const [memoRujKami, setMemoRujKami] = useState<string>('');
  const [memoBilangan, setMemoBilangan] = useState<string>('Bil. 1/2026');
  const [memoTarikhSurat, setMemoTarikhSurat] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [memoTarikhMesyuarat, setMemoTarikhMesyuarat] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [memoMasa, setMemoMasa] = useState<string>('2:15 petang');
  const [memoTempat, setMemoTempat] = useState<string>('Bilik Mesyuarat SJK(C) Chung Hua Balingian');
  const [memoPengerusi, setMemoPengerusi] = useState<string>(principalName);
  const [memoJawatanPengerusi, setMemoJawatanPengerusi] = useState<string>('Guru Besar');
  const [memoSetiausaha, setMemoSetiausaha] = useState<string>(
    (currentUser?.name || 'SETIAUSAHA').toUpperCase()
  );
  const [memoJawatanSetiausaha, setMemoJawatanSetiausaha] = useState<string>(
    'Setiausaha Pengurusan & Minit Mesyuarat Guru'
  );
  const [memoRecipientMode, setMemoRecipientMode] = useState<
    'COMMITTEE_ONLY' | 'ALL_TEACHERS' | 'NONE'
  >('COMMITTEE_ONLY');
  const [memoSelectedTeachers, setMemoSelectedTeachers] = useState<InvitedCommitteeTeacher[]>([]);
  const [memoAiHint, setMemoAiHint] = useState<string>('');
  const [memoFokusText, setMemoFokusText] = useState<string>(
    'Penyelarasan Takwim & Ketetapan Pelaksanaan Unit Sesi 2026\nPembentangan Sasaran KPI & Pelan Strategik Organisasi (PSO)\nPenyelarasan Dokumentasi Evidens One Page Report (OPR) SKPM Kualiti@Sekolah\nPengurusan PCG, BBM & Penyeliaan Berkala'
  );
  const [memoWaModalData, setMemoWaModalData] = useState<{
    title: string;
    pillar: MySGPillar;
    jawatankuasaInduk: string;
    tarikh: string;
    masa: string;
    tempat: string;
    sessionLabel: string;
    waText: string;
    recipients: Array<{
      teacherId: string;
      teacherName: string;
      committeeRole: string;
      phone: string;
    }>;
  } | null>(null);
  const [waTextCopied, setWaTextCopied] = useState<boolean>(false);

  // -------------------- TAB 3: MINIT PKPA 2/1991 STATE --------------------
  const [minitDocId, setMinitDocId] = useState<string>('');
  const [minitSourceMemoId, setMinitSourceMemoId] = useState<string>('');
  const [minitViewMode, setMinitViewMode] = useState<'BOTH' | 'MINIT_ONLY' | 'MAKLUM_BALAS_ONLY'>(
    'BOTH'
  );
  const [minitTitle, setMinitTitle] = useState<string>(
    'MINIT MESYUARAT JAWATANKUASA KURIKULUM SEKOLAH (JKS) BIL. 1/2026'
  );
  const [minitRujKami, setMinitRujKami] = useState<string>('');
  const [minitTarikh, setMinitTarikh] = useState<string>(new Date().toISOString().slice(0, 10));
  const [minitMasa, setMinitMasa] = useState<string>('2:15 petang – 4:15 petang');
  const [minitTempat, setMinitTempat] = useState<string>('Bilik Mesyuarat SJK(C) Chung Hua Balingian');
  const [minitPengerusi, setMinitPengerusi] = useState<string>(
    `${principalName} (Guru Besar)`
  );
  const [minitPencatat, setMinitPencatat] = useState<string>('');
  const [minitTurutHadir, setMinitTurutHadir] = useState<string>('');
  const [minitAttendance, setMinitAttendance] = useState<MinitAttendanceRecord[]>([]);
  const [minitAgendaItems, setMinitAgendaItems] = useState<MinitPKPAAgendaItem[]>([]);

  // Update `memoPengerusi` and `minitPengerusi` automatically once `personnel` finishes loading
  useEffect(() => {
    if (!memoDocId) {
      setMemoPengerusi(principalName);
    }
    if (!minitDocId && !minitSourceMemoId) {
      setMinitPengerusi(`${principalName} (Guru Besar)`);
    }
  }, [principalName, memoDocId, minitDocId, minitSourceMemoId]);

  // -------------------- TAB 4: SURAT LANTIKAN MYSG STATE --------------------
  const [lantikanMode, setLantikanMode] = useState<
    'INDIVIDU_BERSEPADU' | 'IKUT_PORTFOLIO' | 'KUASA_MEROTAN_LAMPIRAN_A' | 'PUKAL_SEMUA_GURU'
  >('INDIVIDU_BERSEPADU');
  const [lantikanTeacherKey, setLantikanTeacherKey] = useState<string>('');
  const [lantikanTarikhSurat, setLantikanTarikhSurat] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [lantikanRujKami, setLantikanRujKami] = useState<string>('YCC3404/500-MYSG/2026(01)');
  const [lantikanDownloadingWord, setLantikanDownloadingWord] = useState<boolean>(false);
  const [lantikanZipping, setLantikanZipping] = useState<boolean>(false);
  const [sijilExternalPrefill, setSijilExternalPrefill] = useState<any>(null);

  // Use ONLY real teachers loaded from Firestore `personnel` when non-empty
  const teacherRoster = useMemo(() => {
    const map = new Map<string, { id: string; name: string; role: string }>();
    if (personnel.length > 0) {
      personnel.forEach((p) => {
        const nameUp = String(p.name || '').trim().toUpperCase();
        if (!nameUp) return;
        map.set(nameUp, {
          id: p.id || nameUp,
          name: nameUp,
          role: (p as any).position || (p as any).role || 'Guru Akademik Biasa',
        });
      });
      return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    }

    OFFICIAL_TEACHERS.forEach((ot) => {
      const nameUp = String(ot.name || '').trim().toUpperCase();
      if (!nameUp || map.has(nameUp)) return;
      map.set(nameUp, {
        id: (ot as any).code || (ot as any).shortCode || nameUp,
        name: nameUp,
        role: ot.position || 'Guru Akademik Biasa',
      });
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [personnel]);

  // ============================================================================
  // REQUIREMENT 3: STRICT ROLE-BASED VISIBILITY ON JAWATANKUASA SELECTOR & ARCHIVE
  // ============================================================================
  const userRbacScope = useMemo(() => {
    const roleUp = String(currentUser?.role || '').trim().toUpperCase();
    const userSub = String((currentUser as any)?.subRole || '').trim().toUpperCase();
    const userNameUp = String(currentUser?.name || '').trim().toUpperCase();
    const userIdUp = String((currentUser as any)?.id || (currentUser as any)?.teacherId || '')
      .trim()
      .toUpperCase();

    const matchedPerson = personnel.find((p) => {
      const pName = String(p.name || '').trim().toUpperCase();
      const pId = String(p.id || '').trim().toUpperCase();
      return (userNameUp && pName === userNameUp) || (userIdUp && pId === userIdUp);
    });

    const pSub = String((matchedPerson as any)?.subRole || userSub || '')
      .trim()
      .toUpperCase();
    const pCat = String((matchedPerson as any)?.category || '').trim().toUpperCase();
    const pPos = String(
      (matchedPerson as any)?.position ||
        (matchedPerson as any)?.role ||
        (currentUser as any)?.position ||
        ''
    ).trim();

    if (
      roleUp === 'PRINCIPAL' ||
      roleUp === 'ADMIN' ||
      roleUp === 'SYSTEM_ADMIN' ||
      pSub === 'GB' ||
      pCat === 'PRINCIPAL' ||
      /\bGURU\s+BESAR\b|^GB$/i.test(pPos)
    ) {
      return {
        tier: 'GB_ADMIN' as const,
        allowedPillars: ['PENTADBIRAN', 'KURIKULUM', 'HEM', 'KOKURIKULUM'] as MySGPillar[],
        userNameUp,
        userIdUp,
        personIdUp: String(matchedPerson?.id || '').trim().toUpperCase(),
      };
    }

    if (pSub === 'PKP' || /PK\s*PENTADBIRAN|PK\s*1|\bPKP\b/i.test(pPos)) {
      return {
        tier: 'PKP' as const,
        allowedPillars: ['PENTADBIRAN', 'KURIKULUM'] as MySGPillar[],
        userNameUp,
        userIdUp,
        personIdUp: String(matchedPerson?.id || '').trim().toUpperCase(),
      };
    }

    if (pSub === 'PKHEM' || /PK\s*HEM|HAL\s+EHWAL\s+MURID|\bPKHEM\b/i.test(pPos)) {
      return {
        tier: 'PKHEM' as const,
        allowedPillars: ['HEM'] as MySGPillar[],
        userNameUp,
        userIdUp,
        personIdUp: String(matchedPerson?.id || '').trim().toUpperCase(),
      };
    }

    if (pSub === 'PKKK' || /PK\s*KOKURIKULUM|\bPKKK\b/i.test(pPos)) {
      return {
        tier: 'PKKK' as const,
        allowedPillars: ['KOKURIKULUM'] as MySGPillar[],
        userNameUp,
        userIdUp,
        personIdUp: String(matchedPerson?.id || '').trim().toUpperCase(),
      };
    }

    return {
      tier: 'GURU' as const,
      allowedPillars: ['PENTADBIRAN', 'KURIKULUM', 'HEM', 'KOKURIKULUM'] as MySGPillar[],
      userNameUp,
      userIdUp,
      personIdUp: String(matchedPerson?.id || '').trim().toUpperCase(),
    };
  }, [currentUser, personnel]);

  const isTeacherAppointedInPortfolio = (p: FullMySGPortfolioItem): boolean => {
    const { userNameUp, userIdUp, personIdUp } = userRbacScope;
    const assignedName = String(p.assignedTeacherName || '').trim().toUpperCase();
    const assignedId = String(p.assignedTeacherId || '').trim().toUpperCase();
    const isPenyelaras =
      (Boolean(userNameUp) && assignedName === userNameUp) ||
      (Boolean(userIdUp) && (assignedId === userIdUp || assignedName === userIdUp)) ||
      (Boolean(personIdUp) && assignedId === personIdUp);

    if (isPenyelaras) return true;

    return (p.ahliList || []).some((a) => {
      if (!a) return false;
      const aName = String(a.teacherName || (a as any).name || '').trim().toUpperCase();
      const aId = String(a.teacherId || '').trim().toUpperCase();
      return (
        (Boolean(userNameUp) && aName === userNameUp) ||
        (Boolean(userIdUp) && (aId === userIdUp || aName === userIdUp)) ||
        (Boolean(personIdUp) && aId === personIdUp)
      );
    });
  };

  // Filtered portfolios visible to the current user according to RBAC rules
  const visiblePortfolios = useMemo(() => {
    if (userRbacScope.tier === 'GB_ADMIN') {
      return portfolios;
    }
    if (
      userRbacScope.tier === 'PKP' ||
      userRbacScope.tier === 'PKHEM' ||
      userRbacScope.tier === 'PKKK'
    ) {
      return portfolios.filter((p) => userRbacScope.allowedPillars.includes(p.pillar));
    }
    // Regular teacher (`GURU`): ONLY portfolios where appointed as Penyelaras or Ahli Jawatankuasa (AJK)
    return portfolios.filter((p) => isTeacherAppointedInPortfolio(p));
  }, [portfolios, userRbacScope]);

  // Visible Level 1 Pillars (hide disallowed or empty Teras tabs for PK / GURU)
  const visiblePillars = useMemo((): MySGPillar[] => {
    const allOrder: MySGPillar[] = ['PENTADBIRAN', 'KURIKULUM', 'HEM', 'KOKURIKULUM'];
    if (userRbacScope.tier === 'GB_ADMIN') return allOrder;
    if (
      userRbacScope.tier === 'PKP' ||
      userRbacScope.tier === 'PKHEM' ||
      userRbacScope.tier === 'PKKK'
    ) {
      return allOrder.filter((pil) => userRbacScope.allowedPillars.includes(pil));
    }
    return allOrder.filter((pil) => visiblePortfolios.some((p) => p.pillar === pil));
  }, [userRbacScope, visiblePortfolios]);

  // Ensure `selectedPillar` and `selectedKodMySG` stay inside `visiblePillars` & `visiblePortfolios`
  useEffect(() => {
    if (visiblePortfolios.length === 0) return;
    if (!visiblePillars.includes(selectedPillar)) {
      const nextPil = visiblePillars[0];
      if (nextPil) {
        setSelectedPillar(nextPil);
        const firstInPil = visiblePortfolios.find((p) => p.pillar === nextPil);
        if (firstInPil) setSelectedKodMySG(firstInPil.kodMySG);
      }
      return;
    }
    const inCurrentPillar = visiblePortfolios.filter((p) => p.pillar === selectedPillar);
    if (!inCurrentPillar.some((p) => p.kodMySG === selectedKodMySG)) {
      if (inCurrentPillar[0]) {
        setSelectedKodMySG(inCurrentPillar[0].kodMySG);
      } else if (visiblePortfolios[0]) {
        setSelectedPillar(visiblePortfolios[0].pillar);
        setSelectedKodMySG(visiblePortfolios[0].kodMySG);
      }
    }
  }, [visiblePillars, visiblePortfolios, selectedPillar, selectedKodMySG]);

  // Currently selected Level 2 portfolio (null if a GURU has 0 assigned committees)
  const selectedPortfolio = useMemo(() => {
    if (visiblePortfolios.length === 0) return undefined;
    return (
      visiblePortfolios.find((p) => p.kodMySG === selectedKodMySG) ||
      visiblePortfolios.find((p) => p.pillar === selectedPillar) ||
      visiblePortfolios[0]
    );
  }, [visiblePortfolios, selectedKodMySG, selectedPillar]);

  // Portfolios under the selected Level 1 Pillar (scoped to visiblePortfolios)
  const pillarPortfolios = useMemo(() => {
    return visiblePortfolios.filter((p) => p.pillar === selectedPillar);
  }, [visiblePortfolios, selectedPillar]);

  // Pillar counts scoped to visiblePortfolios
  const pillarCounts = useMemo(() => {
    return {
      PENTADBIRAN: visiblePortfolios.filter((p) => p.pillar === 'PENTADBIRAN').length,
      KURIKULUM: visiblePortfolios.filter((p) => p.pillar === 'KURIKULUM').length,
      HEM: visiblePortfolios.filter((p) => p.pillar === 'HEM').length,
      KOKURIKULUM: visiblePortfolios.filter((p) => p.pillar === 'KOKURIKULUM').length,
    };
  }, [visiblePortfolios]);

  // Compute assigned Penyelaras + Ahli Jawatankuasa (AJK) for the active portfolio
  const currentCommitteeMembers = useMemo((): InvitedCommitteeTeacher[] => {
    if (!selectedPortfolio) return [];
    const list: InvitedCommitteeTeacher[] = [];
    const seen = new Set<string>();

    if (selectedPortfolio.assignedTeacherName) {
      const nameUp = String(selectedPortfolio.assignedTeacherName || '').trim().toUpperCase();
      if (nameUp) {
        seen.add(nameUp);
        list.push({
          teacherId: selectedPortfolio.assignedTeacherId || nameUp,
          teacherName: nameUp,
          committeeRole: `Penyelaras / ${selectedPortfolio.jawatanRasmi}`,
        });
      }
    }

    (selectedPortfolio.ahliList || []).forEach((ahli) => {
      if (!ahli) return;
      const nameUp = String(ahli.teacherName || (ahli as any).name || '').trim().toUpperCase();
      if (!nameUp || seen.has(nameUp)) return;
      seen.add(nameUp);
      list.push({
        teacherId: ahli.teacherId || nameUp,
        teacherName: nameUp,
        committeeRole: 'Ahli Jawatankuasa (AJK)',
      });
    });

    return list;
  }, [selectedPortfolio]);

  // Load all data from Firestore (`academic_years`, `personnel`, `mysg_catalog`, `ai_setiausaha_documents`, `makluman_tasks`)
  const loadHubData = async () => {
    setLoadingData(true);
    try {
      const resolvedSchool = (effectiveSchoolCode || 'YCC3404').trim() || 'YCC3404';
      const aySlug = (selectedAcademicYear || '2026').replace(/\//g, '-');
      const mysgPrimaryId = `${resolvedSchool}_${aySlug}`;
      const catalogDocId = `mysg_catalog_${resolvedSchool}_${aySlug}`;
      const directGovDocId = `mysg_jawatankuasa_${aySlug}`;
      const govDocId = scopedDocId(resolvedSchool, `mysg_jawatankuasa_${aySlug}`);

      const [yrSnap, pSnap, primarySnap, assignSnap, directGovSnap, govSnap, docsSnap, maklumanSnap] =
        await Promise.all([
          getDocs(collection(db, 'academic_years')).catch(() => null),
          getDocs(collection(db, 'personnel')).catch(() => null),
          getDoc(doc(db, 'mysg_catalog', mysgPrimaryId)).catch(() => null),
          getDoc(doc(db, 'school_config', catalogDocId)).catch(() => null),
          getDoc(doc(db, 'school_governance', directGovDocId)).catch(() => null),
          getDoc(doc(db, 'school_governance', govDocId)).catch(() => null),
          getDocs(collection(db, 'ai_setiausaha_documents')).catch(() => null),
          getDocs(collection(db, 'makluman_tasks')).catch(() => null),
        ]);

      if (yrSnap) {
        const yrList = yrSnap.docs
          .filter((d) => belongsToSchool(d.data() as any, effectiveSchoolCode))
          .map((d) => String((d.data() as any).year || '').trim())
          .filter(Boolean);
        setAvailableYears(
          Array.from(new Set(['2026', '2027', '2028', ...yrList])).sort((a, b) =>
            a.localeCompare(b)
          )
        );
      }

      if (pSnap && !pSnap.empty) {
        const scopedP = pSnap.docs
          .filter((d) => belongsToSchool(d.data() as any, effectiveSchoolCode))
          .map((d) => ({ ...(d.data() as any), id: d.id } as PersonnelProfile))
          .filter((p) => Boolean(p.name));
        scopedP.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        setPersonnel(scopedP);
      }

      if (
        primarySnap?.exists() &&
        Array.isArray(primarySnap.data()?.items) &&
        primarySnap.data().items.length > 0
      ) {
        setPortfolios(hydrate79PortfoliosWithSaved(primarySnap.data().items));
      } else if (
        assignSnap?.exists() &&
        Array.isArray(assignSnap.data()?.items) &&
        assignSnap.data().items.length > 0
      ) {
        setPortfolios(hydrate79PortfoliosWithSaved(assignSnap.data().items));
      } else if (
        directGovSnap?.exists() &&
        Array.isArray(directGovSnap.data()?.items) &&
        directGovSnap.data().items.length > 0
      ) {
        setPortfolios(hydrate79PortfoliosWithSaved(directGovSnap.data().items));
      } else if (
        govSnap?.exists() &&
        Array.isArray(govSnap.data()?.items) &&
        govSnap.data().items.length > 0
      ) {
        setPortfolios(hydrate79PortfoliosWithSaved(govSnap.data().items));
      } else {
        setPortfolios(hydrate79PortfoliosWithSaved(null));
      }

      if (docsSnap) {
        const normalizedDocs = docsSnap.docs
          .map((d) => {
            const dataObj = (d.data() || {}) as any;
            const safeTitle = String(
              dataObj.programTitle ||
                dataObj.title ||
                dataObj.tajukProgram ||
                dataObj.tajuk ||
                'DOKUMEN RASMI SEKOLAH'
            ).trim();
            const safeTarikh = String(
              dataObj.tarikh || dataObj.date || new Date().toISOString().slice(0, 10)
            ).trim();
            const raw = {
              ...dataObj,
              id: d.id,
              programTitle: safeTitle,
              tarikh: safeTarikh,
            } as AISetiausahaDocument;
            const agendaCombined = [
              ...(Array.isArray(raw.agendaList) ? raw.agendaList : []),
              typeof raw.rawNotes === 'string' ? raw.rawNotes : '',
              ...(Array.isArray(raw.objektif) ? raw.objektif : []),
              ...(Array.isArray(raw.pengisianAktiviti) ? raw.pengisianAktiviti : []),
            ].join(' ');
            const resolved = resolveDocumentSessions({
              title: safeTitle,
              agendaText: agendaCombined,
              tarikh: safeTarikh,
              savedAcademicYear: raw.academicYear,
              savedAcademicYears: raw.academicYears,
              fallbackYear: selectedAcademicYear,
            });
            return {
              ...raw,
              programTitle: safeTitle,
              tarikh: safeTarikh,
              academicYear: resolved.primaryYear,
              academicYears: resolved.academicYears,
            } as AISetiausahaDocument;
          })
          .filter((d) => belongsToSchool(d as any, effectiveSchoolCode))
          .sort((a, b) => String(b.tarikh || '').localeCompare(String(a.tarikh || '')));
        setRawSchoolDocs(normalizedDocs);
      }

      if (maklumanSnap) {
        const meetingItems: AISetiausahaDocument[] = maklumanSnap.docs
          .map((d) => ({ ...(d.data() as any), id: d.id }))
          .filter(
            (m: any) =>
              belongsToSchool(m, effectiveSchoolCode) &&
              String(m.category || '').toUpperCase() === 'MESYUARAT'
          )
          .map((m: any) => {
            const agendaStr = Array.isArray(m.agendaList)
              ? m.agendaList.join('\n')
              : String(m.description || m.arahanTindakan || '');
            const resolved = resolveDocumentSessions({
              title: m.title,
              agendaText: agendaStr,
              tarikh: m.dueDate,
              savedAcademicYear: m.academicYear,
              savedAcademicYears: m.academicYears,
              fallbackYear: selectedAcademicYear,
            });
            const invitedFromMakluman: InvitedCommitteeTeacher[] = Array.isArray(m.invitedTeachers)
              ? m.invitedTeachers
              : Array.isArray(m.targetTeachers)
              ? m.targetTeachers.map((tName: string) => ({
                  teacherId: tName,
                  teacherName: String(tName).toUpperCase(),
                  committeeRole: 'Ahli Mesyuarat',
                }))
              : [];
            const rawAgendaSource = Array.isArray(m.agendaList)
              ? m.agendaList
              : m.description
              ? [String(m.description)]
              : [];
            return {
              id: `makluman_ref_${m.id}`,
              docKind: 'MEMO' as const,
              sourceModule: 'MAKLUMAN_TASK',
              sourceMemoId: m.sourceMemoId || m.id,
              schoolCode: effectiveSchoolCode,
              academicYear: resolved.primaryYear,
              academicYears: resolved.academicYears,
              pillar: m.pillar || m.domain || 'PENTADBIRAN',
              kodMySG: m.kodMySG || '',
              jawatankuasaInduk: m.jawatankuasaInduk || m.tindakanLabel || 'Jawatankuasa Sekolah',
              programTitle: String(m.title || 'MESYUARAT SEKOLAH').toUpperCase(),
              rujKami: m.rujKami || '',
              skpmCodeBadge: m.rujKami || '',
              tarikh: m.dueDate || new Date().toISOString().slice(0, 10),
              masa: m.masa || m.dueTime || '2:15 petang',
              tempat: m.venue || m.location || 'Bilik Mesyuarat',
              agendaList: cleanFokusAgendaLines(rawAgendaSource),
              invitedTeachers: invitedFromMakluman,
            };
          });
        setMaklumanMeetings(meetingItems);
      }
    } catch (e) {
      console.warn('Error loading AISetiausahaHub data:', e);
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    loadHubData();
    const resolvedSchool = (effectiveSchoolCode || 'YCC3404').trim() || 'YCC3404';
    const aySlug = (selectedAcademicYear || '2026').replace(/\//g, '-');
    const mysgPrimaryId = `${resolvedSchool}_${aySlug}`;
    const unsub = onSnapshot(
      doc(db, 'mysg_catalog', mysgPrimaryId),
      (snap) => {
        if (snap.exists() && Array.isArray(snap.data()?.items) && snap.data().items.length > 0) {
          setPortfolios(hydrate79PortfoliosWithSaved(snap.data().items));
        }
      },
      () => null
    );
    return () => unsub();
  }, [effectiveSchoolCode, selectedAcademicYear]);

  // Deterministically classify any document or Makluman meeting into its exact Pillar (PENTADBIRAN / KURIKULUM / HEM / KOKURIKULUM)
  const inferDocumentPillar = useMemo(() => {
    return (d: Partial<AISetiausahaDocument> & { domain?: string }): MySGPillar => {
      if (d.kodMySG) {
        const matched = portfolios.find((p) => p.kodMySG === d.kodMySG);
        if (matched) return matched.pillar;
      }
      const explicitPil = String(d.pillar || '').trim().toUpperCase();
      const text = `${d.programTitle || d.tajukMesyuarat || ''} ${d.jawatankuasaInduk || ''}`.toUpperCase();

      const hasPentadbiranKeyword =
        /PENTADBIRAN|PENGURUSAN|MESYUARAT\s+GURU|MESYUARAT\s+STAF|KEWANGAN|ASET|SKPM|PBPPP|SPLKPM|LDP|PIBG|PIBKS|PERANCANGAN\s+STRATEGIK|PEMBENTUKAN\s+JAWATANKUASA|DIALOG\s+PRESTASI\s+PENGURUSAN|TAKWIM\s+PENGURUSAN|JK0[1-9]|JK1[0-5]/i.test(
          text
        ) &&
        !/MESYUARAT\s+(JAWATANKUASA\s+)?KURIKULUM|MESYUARAT\s+(JAWATANKUASA\s+)?HEM|MESYUARAT\s+(JAWATANKUASA\s+)?HAL\s+EHWAL\s+MURID|MESYUARAT\s+(JAWATANKUASA\s+)?KOKURIKULUM|PANITIA/i.test(
          text
        );
      if (hasPentadbiranKeyword) return 'PENTADBIRAN';

      if (
        /KOKURIKULUM|SUKAN|UNIT\s+BERUNIFORM|KELAB|PERSATUAN|KOAKADEMIK|MERENTAS\s+DESA|PAJSK|PERKHEMAHAN|KARNIVAL/i.test(
          text
        )
      ) {
        return 'KOKURIKULUM';
      }

      if (
        /\bHEM\b|HAL\s+EHWAL\s+MURID|DISIPLIN|PENGAWAS|SPBT|RMT|KWAMP|BANTUAN|3K|KESELAMATAN|KEBAJIKAN|APDM|SSDM|KAUNSELING|KEHADIRAN\s+MURID/i.test(
          text
        )
      ) {
        return 'HEM';
      }

      if (
        /KURIKULUM|PANITIA|\bPBD\b|\bUASA\b|PEMULIHAN|TRANSISI|JADUAL\s+WAKTU|PEPERIKSAAN|\bPBS\b|NILAM|\bPSS\b|PUSAT\s+SUMBER|PRASEKOLAH|PDPC|AKADEMIK/i.test(
          text
        )
      ) {
        return 'KURIKULUM';
      }

      if (
        explicitPil === 'PENTADBIRAN' ||
        explicitPil === 'KURIKULUM' ||
        explicitPil === 'HEM' ||
        explicitPil === 'KOKURIKULUM'
      ) {
        return explicitPil as MySGPillar;
      }

      const domUp = String(d.domain || '').trim().toUpperCase();
      if (
        domUp === 'PENTADBIRAN' ||
        domUp === 'KURIKULUM' ||
        domUp === 'HEM' ||
        domUp === 'KOKURIKULUM'
      ) {
        return domUp as MySGPillar;
      }

      return 'PENTADBIRAN';
    };
  }, [portfolios]);

  // Helper to check if a document is within the current user's RBAC visibility scope
  const isDocumentVisibleToUser = useMemo(() => {
    const visibleKodSet = new Set(visiblePortfolios.map((p) => p.kodMySG));
    const visibleJkSet = new Set(
      visiblePortfolios.map((p) => String(p.jawatankuasaInduk || '').trim().toUpperCase())
    );
    return (d: AISetiausahaDocument): boolean => {
      if (userRbacScope.tier === 'GB_ADMIN') return true;
      const preparedUp = String(d.preparedByName || d.createdBy || '').trim().toUpperCase();
      if (userRbacScope.userNameUp && preparedUp.includes(userRbacScope.userNameUp)) {
        return true;
      }
      const docPil = inferDocumentPillar(d);
      if (
        userRbacScope.tier === 'PKP' ||
        userRbacScope.tier === 'PKHEM' ||
        userRbacScope.tier === 'PKKK'
      ) {
        if (docPil && userRbacScope.allowedPillars.includes(docPil)) return true;
        if (d.kodMySG && visibleKodSet.has(d.kodMySG)) return true;
        return false;
      }
      // Regular teacher (`GURU`): only documents for their assigned Jawatankuasa or created by them
      if (d.kodMySG && visibleKodSet.has(d.kodMySG)) return true;
      const docJk = String(d.jawatankuasaInduk || '').trim().toUpperCase();
      if (docJk && visibleJkSet.has(docJk)) return true;
      return false;
    };
  }, [userRbacScope, visiblePortfolios, inferDocumentPillar]);

  // Filter `rawSchoolDocs` by RBAC visibility + `selectedPillar` + `selectedAcademicYear` (matching ANY year in `academicYears`) or show all sessions when `archiveSessionScope === 'ALL'`
  const allDocs = useMemo(() => {
    const rbacAndPillarDocs = rawSchoolDocs.filter(
      (d) => isDocumentVisibleToUser(d) && inferDocumentPillar(d) === selectedPillar
    );
    if (archiveSessionScope === 'ALL') return rbacAndPillarDocs;
    const yr = selectedAcademicYear.slice(0, 4);
    return rbacAndPillarDocs.filter((d) => {
      const yrs =
        Array.isArray(d.academicYears) && d.academicYears.length > 0
          ? d.academicYears
          : [d.academicYear || '2026'];
      return yrs.some((y) => y === selectedAcademicYear || String(y).startsWith(yr));
    });
  }, [
    rawSchoolDocs,
    isDocumentVisibleToUser,
    inferDocumentPillar,
    selectedPillar,
    selectedAcademicYear,
    archiveSessionScope,
  ]);

  // Synchronize default fields ONLY when no saved document (`oprDocId`, `memoDocId`, `minitDocId`, `minitSourceMemoId`) is active
  useEffect(() => {
    if (!selectedPortfolio) return;

    const assignedCoordinator =
      selectedPortfolio.assignedTeacherName ||
      (currentUser?.name || 'SETIAUSAHA PROGRAM').toUpperCase();

    if (!oprDocId) {
      const autoSkas = resolveSkasSelection(
        selectedPortfolio.skpmBucket,
        selectedPortfolio.skpmCodeDisplay || selectedPortfolio.skpmStandardRef,
        selectedPortfolio.pillar
      );
      setOprStandardGroup(autoSkas.standardGroup);
      setOprSubStandardCode(autoSkas.subStandardCode);
      setOprSokonganStandards([]);
      setOprTitle(`PROGRAM & PENYELARASAN ${selectedPortfolio.jawatankuasaInduk.toUpperCase()}`);
      setOprPreparedBy(assignedCoordinator);
      setOprPreparedTitle(selectedPortfolio.jawatanRasmi);
      const drafted = autoDraftOPRSkor4({
        programTitle: `PROGRAM & PENYELARASAN ${selectedPortfolio.jawatankuasaInduk.toUpperCase()}`,
        portfolio: selectedPortfolio,
        sasaran: oprSasaran,
        tempat: oprTempat,
        rawNotes: '',
      });
      setOprObjektifText(drafted.objektif.join('\n'));
      setOprPengisianText(drafted.pengisian.join('\n'));
      setOprImpakText(drafted.impak.join('\n'));
      setOprRefleksiText(drafted.refleksi.join('\n'));
    }

    if (!memoDocId) {
      setMemoTitle(
        `MESYUARAT ${selectedPortfolio.jawatankuasaInduk.toUpperCase()} BIL. 1/${selectedAcademicYear}`
      );
      setMemoBilangan(`Bil. 1/${selectedAcademicYear}`);
      setMemoSetiausaha(assignedCoordinator);
      setMemoJawatanSetiausaha(selectedPortfolio.jawatanRasmi);

      if (currentCommitteeMembers.length > 0) {
        setMemoRecipientMode('COMMITTEE_ONLY');
        setMemoSelectedTeachers(currentCommitteeMembers);
      } else {
        setMemoRecipientMode('ALL_TEACHERS');
        setMemoSelectedTeachers(
          teacherRoster.map((t) => ({
            teacherId: t.id,
            teacherName: t.name,
            committeeRole: t.role,
          }))
        );
      }
    }

    if (!minitSourceMemoId && !minitDocId) {
      setMinitTitle(
        `MINIT MESYUARAT ${selectedPortfolio.jawatankuasaInduk.toUpperCase()} BIL. 1/${selectedAcademicYear}`
      );
      setMinitPencatat(`${assignedCoordinator} (${selectedPortfolio.jawatanRasmi})`);
      setMinitAgendaItems(defaultMinitAgendaItems(selectedPortfolio, selectedAcademicYear));

      const baseRoster =
        currentCommitteeMembers.length > 0
          ? currentCommitteeMembers
          : teacherRoster.map((t) => ({
              teacherId: t.id,
              teacherName: t.name,
              committeeRole: t.role,
            }));
      setMinitAttendance(
        baseRoster.map((m) => ({
          teacherId: m.teacherId,
          teacherName: m.teacherName,
          committeeRole: m.committeeRole,
          status: 'HADIR',
        }))
      );
    }
  }, [selectedPortfolio, selectedAcademicYear, currentCommitteeMembers, teacherRoster]);

  // Handle external prefill from `PaparanMaklumanView` or `KawalanProgramView` (`📩 Memo`, `📝 Minit`, `📸 Smart OPR` buttons)
  useEffect(() => {
    if (!externalPrefill || !externalPrefill.taskItem) return;
    const task = externalPrefill.taskItem;
    if (task.kawalanProgramId) {
      setLinkedKawalanProgramId(String(task.kawalanProgramId));
    }

    const resolved = resolveDocumentSessions({
      title: task.title,
      agendaText: task.description || task.arahanTindakan || '',
      tarikh: task.dueDate || task.tarikhMula,
      fallbackYear: selectedAcademicYear,
    });
    if (resolved.primaryYear && availableYears.includes(resolved.primaryYear)) {
      setSelectedAcademicYear(resolved.primaryYear);
    }

    // Match pillar / portfolio if provided
    if (task.pillar && ['PENTADBIRAN', 'KURIKULUM', 'HEM', 'KOKURIKULUM'].includes(task.pillar)) {
      setSelectedPillar(task.pillar as MySGPillar);
      const firstPortInPillar = portfolios.find((p) => p.pillar === task.pillar);
      if (firstPortInPillar) {
        setSelectedKodMySG(firstPortInPillar.kodMySG);
      }
    }

    const invited: InvitedCommitteeTeacher[] =
      Array.isArray(task.invitedTeachers) && task.invitedTeachers.length > 0
        ? task.invitedTeachers
        : currentCommitteeMembers.length > 0
        ? currentCommitteeMembers
        : teacherRoster.map((t) => ({
            teacherId: t.id,
            teacherName: t.name,
            committeeRole: t.role,
          }));

    const rawPrefillAgenda = Array.isArray(task.agendaList)
      ? task.agendaList
      : task.description
      ? [String(task.description)]
      : [];

    const syntheticMemo: AISetiausahaDocument = {
      id: task.sourceMemoId || `makluman_ref_${task.id || Date.now()}`,
      docKind: 'MEMO',
      schoolCode: effectiveSchoolCode,
      academicYear: resolved.primaryYear,
      academicYears: resolved.academicYears,
      kodMySG: task.kodMySG || selectedPortfolio?.kodMySG,
      jawatankuasaInduk: task.jawatankuasaInduk || selectedPortfolio?.jawatankuasaInduk,
      standardGroup: task.standardGroup,
      subStandardCode: task.subStandardCode,
      subStandardTitle: task.subStandardTitle,
      programTitle: String(task.title || 'MESYUARAT SEKOLAH').toUpperCase(),
      tarikh: task.dueDate || task.tarikhMula || new Date().toISOString().slice(0, 10),
      masa: task.dueTime || task.masa || '2:15 petang',
      tempat: task.location || task.venue || task.tempat || 'Bilik Mesyuarat',
      agendaList: cleanFokusAgendaLines(rawPrefillAgenda),
      invitedTeachers: invited,
    };

    if (externalPrefill.targetTab === 'MINIT') {
      handleImportMemoIntoMinit(syntheticMemo);
      setShowModuleHub(false);
    } else if (externalPrefill.targetTab === 'MEMO') {
      handleLoadSavedMemo(syntheticMemo);
      setShowModuleHub(false);
    } else if (externalPrefill.targetTab === 'SURAT_LANTIKAN') {
      setLantikanMode('KUASA_MEROTAN_LAMPIRAN_A');
      setLantikanRujKami(`${effectiveSchoolCode}/700-HEM/ROTAN/${resolved.primaryYear}(01)`);
      if (task.recipientName) {
        setLantikanTeacherKey(String(task.recipientName).toUpperCase());
      }
      setActiveTab('LANTIKAN');
      setShowModuleHub(false);
      setBannerMsg({
        type: 'info',
        text: `Mod Surat Penurunan Kuasa Merotan (Lampiran A — SPI Bil. 7/2003) telah disediakan untuk pengesahan Guru Besar.`,
      });
    } else if (externalPrefill.targetTab === 'SIJIL') {
      setSijilExternalPrefill(task);
      setActiveTab('SIJIL');
      setShowModuleHub(false);
    } else {
      // Prefill Smart OPR fields from Kawalan Program / Makluman
      const resolvedSkas = resolveSkasSelection(
        task.standardGroup,
        task.subStandardCode,
        task.pillar || selectedPortfolio?.pillar
      );
      setOprDocId('');
      setOprStandardGroup(resolvedSkas.standardGroup);
      setOprSubStandardCode(resolvedSkas.subStandardCode);
      setOprTitle(String(task.title || 'LAPORAN PROGRAM SEKOLAH').toUpperCase());
      setOprTarikh(task.dueDate || task.tarikhMula || new Date().toISOString().slice(0, 10));
      setOprMasa(task.masa || task.dueTime || '08:00 pagi – 12:00 tengah hari');
      setOprTempat(task.location || task.tempat || effectiveSchoolName);
      setOprSasaran(task.sasaran || 'Semua Guru & Murid');
      if (task.objektif || task.kpi) {
        setOprObjektifText(
          [task.objektif, task.kpi ? `Sasaran KPI: ${task.kpi}` : ''].filter(Boolean).join('\n')
        );
      }
      if (task.strategi || task.description) {
        setOprRawNotes(String(task.strategi || task.description || ''));
        setOprPengisianText(String(task.strategi || task.description || ''));
      }
      if (task.picName) {
        setOprPreparedBy(String(task.picName).toUpperCase());
      }
      setActiveTab('OPR');
      setShowModuleHub(false);
      setBannerMsg({
        type: 'info',
        text: `Mod Smart OPR sedia untuk program "${String(task.title || '').toUpperCase()}" (${resolvedSkas.standardGroup} • ${resolvedSkas.subStandardCode}). Apabila disimpan & diarkib ke Google Drive, status PDCA program akan automatik bergerak ke "Menunggu Semakan (Check)".`,
      });
    }
    if (onClearExternalPrefill) onClearExternalPrefill();
  }, [externalPrefill]);

  useEffect(() => {
    if (externalPrefill) return;
    if (initialTab) {
      setActiveTab(initialTab);
      setShowModuleHub(false);
    } else if (modularMode && jumpToken > 0) {
      setShowModuleHub(true);
    }
  }, [initialTab, jumpToken, modularMode, externalPrefill]);

  // Set initial teacher for Surat Lantikan
  useEffect(() => {
    if (!lantikanTeacherKey && teacherRoster.length > 0) {
      const firstAssigned =
        visiblePortfolios.find((p) => Boolean(p.assignedTeacherName))?.assignedTeacherName ||
        portfolios.find((p) => Boolean(p.assignedTeacherName))?.assignedTeacherName ||
        teacherRoster[0].name;
      setLantikanTeacherKey(firstAssigned);
    }
  }, [teacherRoster, visiblePortfolios, portfolios, lantikanTeacherKey]);

  const handleAddCustomYear = async () => {
    const clean = newYearStr.trim();
    if (!clean) return;
    try {
      const docId = scopedDocId(effectiveSchoolCode, clean);
      await setDoc(
        doc(db, 'academic_years', docId),
        {
          id: docId,
          schoolCode: effectiveSchoolCode,
          year: clean,
          status: 'planning',
        },
        { merge: true }
      ).catch(() => null);
      setAvailableYears((prev) =>
        Array.from(new Set([...prev, clean])).sort((a, b) => a.localeCompare(b))
      );
      setSelectedAcademicYear(clean);
    } finally {
      setNewYearStr('');
      setShowNewYearInput(false);
    }
  };

  // Filtered documents by kind (strictly isolated by `selectedPillar` so PENTADBIRAN meetings are never mixed with KURIKULUM / HEM / KOKURIKULUM)
  const oprDocs = useMemo(() => allDocs.filter((d) => d.docKind === 'OPR'), [allDocs]);
  const memoDocs = useMemo(() => {
    const savedMemos = allDocs.filter((d) => d.docKind === 'MEMO');
    const savedTitles = new Set(
      savedMemos
        .map((m) => String(m.programTitle || '').trim().toUpperCase())
        .filter(Boolean)
    );
    const extraMakluman = maklumanMeetings.filter((m) => {
      if (!isDocumentVisibleToUser(m)) return false;
      if (inferDocumentPillar(m) !== selectedPillar) return false;
      const mTitle = String(m.programTitle || '').trim().toUpperCase();
      if (mTitle && savedTitles.has(mTitle)) return false;
      if (archiveSessionScope === 'ALL') return true;
      const yrs = m.academicYears || [m.academicYear || '2026'];
      return yrs.includes(selectedAcademicYear);
    });
    const combined = [...savedMemos, ...extraMakluman];
    return combined.sort((a, b) => {
      const aMatch = selectedPortfolio && a.kodMySG === selectedPortfolio.kodMySG ? 1 : 0;
      const bMatch = selectedPortfolio && b.kodMySG === selectedPortfolio.kodMySG ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return String(b.tarikh || '').localeCompare(String(a.tarikh || ''));
    });
  }, [
    allDocs,
    maklumanMeetings,
    isDocumentVisibleToUser,
    inferDocumentPillar,
    selectedPillar,
    selectedPortfolio,
    archiveSessionScope,
    selectedAcademicYear,
  ]);
  const minitDocs = useMemo(() => {
    const list = allDocs.filter((d) => d.docKind === 'MINIT');
    return list.sort((a, b) => {
      const aMatch = selectedPortfolio && a.kodMySG === selectedPortfolio.kodMySG ? 1 : 0;
      const bMatch = selectedPortfolio && b.kodMySG === selectedPortfolio.kodMySG ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return String(b.tarikh || '').localeCompare(String(a.tarikh || ''));
    });
  }, [allDocs, selectedPortfolio]);

  const activeOprSkas = useMemo(
    () =>
      resolveSkasSelection(
        oprStandardGroup,
        oprSubStandardCode,
        selectedPortfolio?.pillar
      ),
    [oprStandardGroup, oprSubStandardCode, selectedPortfolio?.pillar]
  );

  const activeOprSokonganList = useMemo(() => {
    const seen = new Set<string>([activeOprSkas.subStandardCode]);
    const list: ReturnType<typeof resolveSkasSelection>[] = [];
    oprSokonganStandards.forEach((s) => {
      const res = resolveSkasSelection(s.standardGroup, s.subStandardCode, selectedPortfolio?.pillar);
      if (!seen.has(res.subStandardCode) && list.length < 2) {
        seen.add(res.subStandardCode);
        list.push(res);
      }
    });
    return list;
  }, [oprSokonganStandards, activeOprSkas.subStandardCode, selectedPortfolio?.pillar]);

  const activeOprStandardsPayload = useMemo(
    () =>
      [activeOprSkas, ...activeOprSokonganList].map((r) => ({
        standardGroup: r.standardGroup,
        subStandardCode: r.subStandardCode,
        subStandardTitle: r.subStandardTitle,
      })),
    [activeOprSkas, activeOprSokonganList]
  );

  // All visible OPR docs across all pillars for the selected session so Radar Evidens always counts Std 1 - Std 5 accurately
  const radarOprDocs = useMemo(() => {
    const visibleOprs = rawSchoolDocs.filter(
      (d) => d.docKind === 'OPR' && isDocumentVisibleToUser(d)
    );
    if (archiveSessionScope === 'ALL') return visibleOprs;
    const yr = selectedAcademicYear.slice(0, 4);
    return visibleOprs.filter((d) => {
      const yrs =
        Array.isArray(d.academicYears) && d.academicYears.length > 0
          ? d.academicYears
          : [d.academicYear || '2026'];
      return yrs.some((y) => y === selectedAcademicYear || String(y).startsWith(yr));
    });
  }, [rawSchoolDocs, isDocumentVisibleToUser, archiveSessionScope, selectedAcademicYear]);

  // SKPM Radar counts across OPR docs + Multi-Standard (Utama + up to 2 Sokongan) resolution
  const skpmRadarCounts = useMemo(() => {
    const resolveDocSkas = (d: AISetiausahaDocument) =>
      resolveSkasSelection(
        d.standardGroup || d.skpmBucket,
        d.subStandardCode || d.skpmCodeBadge || d.skpmAspek || d.skpmStandard,
        d.pillar
      );

    const resolveDocAllSkas = (d: AISetiausahaDocument) => {
      const primary = resolveDocSkas(d);
      const seen = new Set<string>([primary.subStandardCode]);
      const list = [{ skas: primary, isRujukan: false }];
      if (Array.isArray(d.standards) && d.standards.length > 0) {
        d.standards.slice(0, 3).forEach((s, idx) => {
          const r = resolveSkasSelection(s.standardGroup, s.subStandardCode, d.pillar);
          if (!seen.has(r.subStandardCode)) {
            seen.add(r.subStandardCode);
            list.push({ skas: r, isRujukan: idx > 0 });
          }
        });
      }
      return list;
    };

    const matchBucket = (d: AISetiausahaDocument, key: string): boolean => {
      if (key === 'Semua') return true;
      const allSkas = resolveDocAllSkas(d);
      if (allSkas.some((item) => item.skas.standardGroup === key)) return true;
      const combined = `${d.standardGroup || ''} ${d.subStandardCode || ''} ${(d.standards || []).map((s) => `${s.standardGroup} ${s.subStandardCode}`).join(' ')} ${d.skpmBucket || ''} ${d.secondarySkpmBucket || ''} ${(d.additionalSkpmBuckets || []).join(' ')} ${d.skpmCodeBadge || ''} ${d.skpmStandard || ''}`.toUpperCase();
      if (key === 'Std 1') return /STD 1\b|STANDARD 1\b|\b1\.[123]/.test(combined);
      if (key === 'Std 2') return /STD 2\b|STANDARD 2\b|\b2\.[1-7]/.test(combined);
      if (key === 'Std 3.1') return /\b3\.1|KURIKULUM/.test(combined);
      if (key === 'Std 3.2') return /\b3\.2|KOKURIKULUM/.test(combined);
      if (key === 'Std 3.3') return /\b3\.3|\bHEM\b|HAL EHWAL MURID/.test(combined);
      if (key === 'Std 4') return /STD 4\b|STANDARD 4\b|PDPC|\b4\.[1-6]/.test(combined);
      if (key === 'Std 5') return /STD 5\b|STANDARD 5\b|\b5\.[123]/.test(combined);
      return false;
    };
    const buckets = ['Semua', 'Std 1', 'Std 2', 'Std 3.1', 'Std 3.2', 'Std 3.3', 'Std 4', 'Std 5'];
    const counts: Record<string, number> = {};
    buckets.forEach((b) => {
      counts[b] = radarOprDocs.filter((d) => matchBucket(d, b)).length;
    });
    return { counts, matchBucket, resolveDocSkas, resolveDocAllSkas };
  }, [radarOprDocs]);

  const filteredOprDocs = useMemo(() => {
    return radarOprDocs.filter((d) => skpmRadarCounts.matchBucket(d, skpmRadarFilter));
  }, [radarOprDocs, skpmRadarCounts, skpmRadarFilter]);

  const groupedRadarOprBySubStandard = useMemo(() => {
    const groupsMap = new Map<
      string,
      {
        standardGroup: string;
        subStandardCode: string;
        subStandardTitle: string;
        dropdownLabel: string;
        drivePath: string;
        folderUrl: string;
        docs: Array<{ doc: AISetiausahaDocument; isRujukan: boolean }>;
      }
    >();

    filteredOprDocs.forEach((d) => {
      const allSkasEntries = skpmRadarCounts.resolveDocAllSkas(d);
      allSkasEntries.forEach(({ skas, isRujukan }, idx) => {
        if (skpmRadarFilter !== 'Semua' && skas.standardGroup !== skpmRadarFilter) {
          return;
        }
        const key = skas.subStandardCode;
        const linkedPathForIdx =
          Array.isArray(d.linkedPaths) && d.linkedPaths[idx] ? d.linkedPaths[idx] : '';
        const docFolderPath =
          linkedPathForIdx ||
          (!isRujukan
            ? d.folderPath ||
              d.driveFolderPath ||
              (d.driveTargetFolderPath && d.driveTargetFolderPath.length > 0
                ? d.driveTargetFolderPath.join(' / ')
                : skas.driveTargetFolderPath.join(' / '))
            : skas.driveTargetFolderPath.join(' / '));
        const docFolderUrl =
          d.folderUrl || d.driveFolderUrl || d.fileUrl || d.driveFileUrl || '';
        const existing = groupsMap.get(key);
        if (existing) {
          if (!existing.docs.some((entry) => entry.doc.id === d.id)) {
            existing.docs.push({ doc: d, isRujukan });
          }
          if (!existing.folderUrl && docFolderUrl) {
            existing.folderUrl = docFolderUrl;
          }
          if (!isRujukan && (d.folderPath || d.driveFolderPath) && existing.drivePath !== docFolderPath) {
            existing.drivePath = docFolderPath;
          }
        } else {
          groupsMap.set(key, {
            standardGroup: skas.standardGroup,
            subStandardCode: skas.subStandardCode,
            subStandardTitle: skas.subStandardTitle,
            dropdownLabel: skas.dropdownLabel,
            drivePath: docFolderPath,
            folderUrl: docFolderUrl,
            docs: [{ doc: d, isRujukan }],
          });
        }
      });
    });

    return Array.from(groupsMap.values()).sort((a, b) =>
      a.subStandardCode.localeCompare(b.subStandardCode, undefined, { numeric: true })
    );
  }, [filteredOprDocs, skpmRadarCounts, skpmRadarFilter]);

  // -------------------- ACTION HANDLERS --------------------
  const handlePhotoUpload = (slotIndex: number, file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target?.result || '');
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 640;
        let w = img.width;
        let h = img.height;
        if (w > h && w > maxDim) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else if (h >= w && h > maxDim) {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL('image/jpeg', 0.78);
          setOprPhotos((prev) => {
            const next = [...prev];
            next[slotIndex] = compressed;
            return next;
          });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleAutoFormalizeOPR = () => {
    if (!selectedPortfolio) return;

    const drafted = autoDraftOPRSkor4({
      programTitle: oprTitle,
      portfolio: selectedPortfolio,
      sasaran: oprSasaran,
      tempat: oprTempat,
      rawNotes: oprRawNotes,
      tarikh: oprTarikh,
      masa: oprMasa,
      academicYear: selectedAcademicYear,
      standardGroup: activeOprSkas.standardGroup,
      subStandardCode: activeOprSkas.subStandardCode,
      subStandardTitle: activeOprSkas.subStandardTitle,
      kualitiStatement: activeOprSkas.kualitiStatement,
      sokonganStandards: activeOprSokonganList.map((s) => ({
        standardGroup: s.standardGroup,
        subStandardCode: s.subStandardCode,
        subStandardTitle: s.subStandardTitle,
      })),
    });

    setOprObjektifText(drafted.objektif.join('\n'));
    setOprPengisianText(drafted.pengisian.join('\n'));
    setOprImpakText(drafted.impak.join('\n'));
    setOprRefleksiText(drafted.refleksi.join('\n'));

    const notice = `Templat SKPM Skor 4 (${activeOprSkas.standardGroup} • ${activeOprSkas.subStandardCode}) berjaya dijana secara tempatan berdasarkan kata kunci anda.`;
    setOprDraftNotice(notice);
    setBannerMsg({
      type: 'success',
      text: notice,
    });
  };

  const [syncingDriveDocId, setSyncingDriveDocId] = useState<string | null>(null);

  const handleSyncSavedDocToDrive = async (
    d: AISetiausahaDocument,
    elementId?: string,
    silentSuccessPrefix?: string
  ) => {
    setSyncingDriveDocId(d.id);
    try {
      const summaryLines = [
        ...(d.objektif || []).map((x) => `Objektif: ${x}`),
        ...(d.pengisianAktiviti || []).map((x) => `Aktiviti: ${x}`),
        ...(d.impak || []).map((x) => `Impak: ${x}`),
        ...(d.agendaList || []).map((x) => `Agenda: ${x}`),
      ];
      const isSuratLantikan = d.docKind === 'SURAT_LANTIKAN';
      const resolvedSkas = resolveSkasSelection(
        d.standardGroup ||
          (isSuratLantikan ? 'Std 2' : d.skpmBucket || selectedPortfolio?.skpmBucket),
        d.subStandardCode ||
          (isSuratLantikan
            ? '2.1.1'
            : d.skpmCodeBadge ||
              selectedPortfolio?.skpmCodeDisplay ||
              selectedPortfolio?.skpmStandardRef),
        d.pillar || selectedPortfolio?.pillar
      );
      const resolvedBucket =
        resolvedSkas.standardGroup || d.skpmBucket || selectedPortfolio?.skpmBucket || 'Std 3.1';
      const resolvedCodeBadge =
        `${resolvedSkas.subStandardCode} — ${resolvedSkas.subStandardTitle}` ||
        d.skpmCodeBadge ||
        selectedPortfolio?.skpmCodeDisplay ||
        d.docKind;
      const resolvedStandard =
        resolvedSkas.standardFullTitle || d.skpmStandard || selectedPortfolio?.skpmStandardTitle || '';
      const resolvedPillar = d.pillar || selectedPortfolio?.pillar || '';

      const docStandards =
        Array.isArray(d.standards) && d.standards.length > 0
          ? d.standards.slice(0, 3)
          : [
              {
                standardGroup: resolvedSkas.standardGroup,
                subStandardCode: resolvedSkas.subStandardCode,
                subStandardTitle: resolvedSkas.subStandardTitle,
              },
            ];

      const fallbackHtml = buildFallbackDriveHtml({
        schoolCode: d.schoolCode || effectiveSchoolCode,
        academicYear: d.academicYear || selectedAcademicYear,
        docKind: d.docKind,
        standardGroup: resolvedSkas.standardGroup,
        subStandardCode: resolvedSkas.subStandardCode,
        subStandardTitle: resolvedSkas.subStandardTitle,
        standards: docStandards,
        driveTargetFolderPath: d.driveTargetFolderPath || resolvedSkas.driveTargetFolderPath,
        skpmBucket: resolvedBucket,
        skpmCodeBadge: resolvedCodeBadge,
        skpmStandard: resolvedStandard,
        pillar: resolvedPillar,
        programTitle: d.programTitle,
        tarikh: d.tarikh,
        summaryLines,
      });

      const res = await syncDocumentToSchoolDrive({
        schoolCode: d.schoolCode || effectiveSchoolCode,
        schoolName: effectiveSchoolName,
        schoolLogoUrl: effectiveSchoolLogo,
        academicYear: d.academicYear || selectedAcademicYear,
        docKind: d.docKind,
        standardGroup: resolvedSkas.standardGroup,
        subStandardCode: resolvedSkas.subStandardCode,
        subStandardTitle: resolvedSkas.subStandardTitle,
        standards: docStandards,
        driveTargetFolderPath: d.driveTargetFolderPath || resolvedSkas.driveTargetFolderPath,
        skpmBucket: resolvedBucket,
        skpmCodeBadge: resolvedCodeBadge,
        skpmStandard: resolvedStandard,
        skpmAspek:
          `SUB-STANDARD ${resolvedSkas.subStandardCode}: ${resolvedSkas.subStandardTitle.toUpperCase()}` ||
          d.skpmAspek ||
          selectedPortfolio?.skpmAspekTitle ||
          '',
        skpmStandardKualiti:
          resolvedSkas.kualitiStatement ||
          d.skpmStandardKualiti ||
          selectedPortfolio?.skpmKualitiStatement ||
          '',
        pillar: resolvedPillar,
        kodMySG: d.kodMySG || selectedPortfolio?.kodMySG || resolvedSkas.subStandardCode,
        jawatankuasaInduk: d.jawatankuasaInduk || selectedPortfolio?.jawatankuasaInduk || '',
        programTitle: d.programTitle,
        tarikh: d.tarikh,
        masa: d.masa,
        tempat: d.tempat,
        sasaran: d.sasaran,
        peringkat: d.peringkat,
        pencapaian: d.pencapaian,
        objektif: d.objektif,
        pengisianAktiviti: d.pengisianAktiviti,
        impak: d.impak,
        refleksiDanTindakanSusulan: d.refleksiDanTindakanSusulan,
        preparedByName: d.preparedByName,
        preparedByTitle: d.preparedByTitle,
        elementId,
        htmlContent: elementId ? undefined : fallbackHtml,
        photos: d.photos || [],
      });

      if (res.success) {
        const nowIso = new Date().toISOString();
        const savedFolderPath =
          res.folderPath ||
          (
            res.driveTargetFolderPath ||
            d.driveTargetFolderPath ||
            resolvedSkas.driveTargetFolderPath
          ).join(' / ');
        const savedLinkedPaths =
          Array.isArray(res.linkedPaths) && res.linkedPaths.length > 0
            ? res.linkedPaths
            : d.linkedPaths || [savedFolderPath];
        const savedFileUrl = res.fileUrl || res.folderUrl || '';
        const savedFolderUrl = res.folderUrl || res.fileUrl || '';
        if (!String(d.id || '').startsWith('MAKLUMAN_MEMO_')) {
          await setDoc(
            doc(db, 'ai_setiausaha_documents', d.id),
            deepSanitizeFirestore({
              ...d,
              standardGroup: resolvedSkas.standardGroup,
              subStandardCode: resolvedSkas.subStandardCode,
              subStandardTitle: resolvedSkas.subStandardTitle,
              standards: res.standards || docStandards,
              linkedPaths: savedLinkedPaths,
              folderPath: savedFolderPath,
              fileUrl: savedFileUrl,
              folderUrl: savedFolderUrl,
              driveFolderUrl: savedFolderUrl,
              driveFileUrl: savedFileUrl,
              driveFolderPath: savedFolderPath,
              driveTargetFolderPath:
                res.driveTargetFolderPath ||
                d.driveTargetFolderPath ||
                resolvedSkas.driveTargetFolderPath,
              driveSyncedAt: nowIso,
              updatedAt: nowIso,
            }),
            { merge: true }
          );
        }

        // Automatically sync Kawalan Program PDCA checklist & status -> Menunggu Semakan (Check)
        try {
          const targetProgId = linkedKawalanProgramId || d.sourceActivityId || '';
          if (targetProgId && d.docKind === 'OPR') {
            const progRef = doc(db, 'kawalan_programs', targetProgId);
            const progSnap = await getDoc(progRef);
            if (progSnap.exists()) {
              const pData: any = progSnap.data();
              const updatedChecklist = Array.isArray(pData.checklist)
                ? pData.checklist.map((item: any) =>
                    item.stepKey === 'OPR' || item.stepKey === 'PELAKSANAAN'
                      ? {
                          ...item,
                          done: true,
                          completedAt: nowIso,
                          completedBy: currentUser?.name || d.preparedByName || 'Guru',
                          evidenceUrl: savedFileUrl || savedFolderUrl || item.evidenceUrl || '',
                          linkedDocId: d.id,
                        }
                      : item
                  )
                : [];
              const nextStage = pData.pdcaStage === 'ACT' ? 'ACT' : 'CHECK';
              await setDoc(
                progRef,
                deepSanitizeFirestore({
                  linkedOprDocId: d.id,
                  oprSubmitted: true,
                  oprSubmittedAt: nowIso,
                  driveFileUrl: savedFileUrl || pData.driveFileUrl || '',
                  driveFolderUrl: savedFolderUrl || pData.driveFolderUrl || '',
                  driveFolderPath: savedFolderPath || pData.driveFolderPath || '',
                  checklist: updatedChecklist,
                  pdcaStage: nextStage,
                  updatedAt: nowIso,
                }),
                { merge: true }
              );
            }
          }
        } catch (pdcaSyncErr) {
          console.warn('Auto-sync Kawalan Program PDCA on Drive archive:', pdcaSyncErr);
        }

        await loadHubData();
        setBannerMsg({
          type: 'success',
          text: silentSuccessPrefix
            ? `${silentSuccessPrefix} & disegerakkan ke Google Drive Rasmi Sekolah (${savedFolderPath})!`
            : `☁️ "${d.programTitle}" berjaya dihantar ke Google Drive Rasmi Sekolah (${savedFolderPath})!`,
        });
      } else if (!silentSuccessPrefix) {
        setBannerMsg({
          type: 'info',
          text: `Simpanan tempatan selesai. Status Drive Sekolah: ${res.error || 'Sila semak sambungan Webhook.'}`,
        });
      }
    } catch (err: any) {
      if (!silentSuccessPrefix) {
        setBannerMsg({
          type: 'info',
          text: `Gagal menghantar ke Google Drive Sekolah: ${err?.message || 'Ralat rangkaian'}`,
        });
      }
    } finally {
      setSyncingDriveDocId(null);
    }
  };

  const handleSaveOPR = async () => {
    if (!oprTitle.trim() || !selectedPortfolio) return;
    const resolvedSession = resolveDocumentSessions({
      title: oprTitle,
      agendaText: `${oprRawNotes} ${oprObjektifText} ${oprPengisianText}`,
      tarikh: oprTarikh,
      fallbackYear: selectedAcademicYear,
    });
    const docId =
      oprDocId ||
      scopedDocId(
        effectiveSchoolCode,
        `opr_${resolvedSession.primaryYear}_${Date.now()}`
      );
    const existingDoc = rawSchoolDocs.find((x) => x.id === docId);
    const payload: AISetiausahaDocument = {
      id: docId,
      docKind: 'OPR',
      schoolCode: effectiveSchoolCode,
      academicYear: resolvedSession.primaryYear,
      academicYears: resolvedSession.academicYears,
      pillar: selectedPortfolio.pillar,
      kodMySG: selectedPortfolio.kodMySG,
      jawatankuasaInduk: selectedPortfolio.jawatankuasaInduk,
      jawatanRasmi: selectedPortfolio.jawatanRasmi,
      standardGroup: activeOprSkas.standardGroup,
      subStandardCode: activeOprSkas.subStandardCode,
      subStandardTitle: activeOprSkas.subStandardTitle,
      standards: activeOprStandardsPayload,
      secondarySkpmBucket: activeOprSokonganList[0]?.standardGroup,
      additionalSkpmBuckets: activeOprSokonganList.map((s) => s.standardGroup),
      driveTargetFolderPath: activeOprSkas.driveTargetFolderPath,
      linkedPaths: [activeOprSkas, ...activeOprSokonganList].map((s) =>
        s.driveTargetFolderPath.join(' / ')
      ),
      skpmBucket: activeOprSkas.standardGroup,
      skpmCodeBadge:
        activeOprStandardsPayload.length > 1
          ? activeOprStandardsPayload.map((s) => s.subStandardCode).join(' + ')
          : `${activeOprSkas.subStandardCode} — ${activeOprSkas.subStandardTitle}`,
      skpmStandard: activeOprSkas.standardFullTitle,
      skpmAspek: `SUB-STANDARD ${activeOprSkas.subStandardCode}: ${activeOprSkas.subStandardTitle.toUpperCase()}`,
      skpmStandardKualiti: activeOprSkas.kualitiStatement,
      programTitle: oprTitle.trim().toUpperCase(),
      tarikh: oprTarikh,
      masa: oprMasa.trim(),
      tempat: oprTempat.trim(),
      sasaran: oprSasaran.trim(),
      rawNotes: oprRawNotes,
      objektif: oprObjektifText
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
      pengisianAktiviti: oprPengisianText
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
      impak: oprImpakText
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
      refleksiDanTindakanSusulan: oprRefleksiText
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
      photos: oprPhotos.filter(Boolean),
      preparedByName: (oprPreparedBy || currentUser?.name || 'SETIAUSAHA').toUpperCase(),
      preparedByTitle: oprPreparedTitle || selectedPortfolio.jawatanRasmi,
      folderUrl: existingDoc?.folderUrl || existingDoc?.driveFolderUrl,
      fileUrl: existingDoc?.fileUrl || existingDoc?.driveFileUrl,
      folderPath:
        existingDoc?.folderPath ||
        existingDoc?.driveFolderPath ||
        activeOprSkas.driveTargetFolderPath.join(' / '),
      driveFolderUrl: existingDoc?.driveFolderUrl || existingDoc?.folderUrl,
      driveFileUrl: existingDoc?.driveFileUrl || existingDoc?.fileUrl,
      driveFolderPath:
        existingDoc?.driveFolderPath ||
        existingDoc?.folderPath ||
        activeOprSkas.driveTargetFolderPath.join(' / '),
      driveSyncedAt: existingDoc?.driveSyncedAt,
      createdAt: existingDoc?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'ai_setiausaha_documents', docId), deepSanitizeFirestore(payload), {
      merge: true,
    });
    setOprDocId(docId);

    // Immediately mark OPR completed & advance Kawalan Program PDCA to 'CHECK' (Menunggu Semakan)
    try {
      const nowIso = new Date().toISOString();
      let targetProgId = linkedKawalanProgramId;
      if (!targetProgId) {
        // Check if any kawalan_programs in active school matches title + subStandardCode
        const kpSnap = await getDocs(collection(db, 'kawalan_programs')).catch(() => null);
        if (kpSnap) {
          const cleanTitle = payload.programTitle.trim().toUpperCase();
          const matchedProg = kpSnap.docs.find((kd) => {
            const kData: any = kd.data();
            return (
              belongsToSchool(kData, effectiveSchoolCode) &&
              (String(kData.title || '').trim().toUpperCase() === cleanTitle ||
                kData.linkedOprDocId === docId)
            );
          });
          if (matchedProg) targetProgId = matchedProg.id;
        }
      }

      if (targetProgId) {
        const progRef = doc(db, 'kawalan_programs', targetProgId);
        const progSnap = await getDoc(progRef);
        if (progSnap.exists()) {
          const pData: any = progSnap.data();
          const updatedChecklist = Array.isArray(pData.checklist)
            ? pData.checklist.map((item: any) =>
                item.stepKey === 'OPR' || item.stepKey === 'PELAKSANAAN'
                  ? {
                      ...item,
                      done: true,
                      completedAt: nowIso,
                      completedBy: currentUser?.name || payload.preparedByName || 'Guru',
                      linkedDocId: docId,
                    }
                  : item
              )
            : [];
          const nextStage = pData.pdcaStage === 'ACT' ? 'ACT' : 'CHECK';
          await setDoc(
            progRef,
            deepSanitizeFirestore({
              linkedOprDocId: docId,
              oprSubmitted: true,
              oprSubmittedAt: nowIso,
              driveFolderPath:
                payload.driveFolderPath || activeOprSkas.driveTargetFolderPath.join(' / '),
              checklist: updatedChecklist,
              pdcaStage: nextStage,
              updatedAt: nowIso,
            }),
            { merge: true }
          );
        }
      }
    } catch (err) {
      console.warn('Auto-advance Kawalan Program on OPR save:', err);
    }

    await loadHubData();
    setBannerMsg({
      type: 'success',
      text: `Poster OPR "${payload.programTitle}" telah disimpan ke Arkib (${activeOprSkas.standardGroup} • ${activeOprSkas.subStandardCode}) & status Kawalan Program PDCA dikemas kini ke "Menunggu Semakan (Check)". Menyegerak ke Google Drive Sekolah...`,
    });
    void handleSyncSavedDocToDrive(
      { ...payload, sourceActivityId: linkedKawalanProgramId || payload.sourceActivityId },
      'ai-setiausaha-opr-poster',
      `Poster OPR "${payload.programTitle}" telah disimpan (${activeOprSkas.standardGroup} • ${activeOprSkas.subStandardCode})`
    );
  };

  const handleLoadSavedOPR = (d: AISetiausahaDocument) => {
    setOprDocId(d.id);
    if (d.kodMySG) {
      const matched = portfolios.find((p) => p.kodMySG === d.kodMySG);
      if (matched) {
        setSelectedPillar(matched.pillar);
        setSelectedKodMySG(matched.kodMySG);
      }
    }
    const resolvedSkas = resolveSkasSelection(
      d.standardGroup || d.skpmBucket,
      d.subStandardCode || d.skpmCodeBadge || d.skpmAspek,
      d.pillar
    );
    setOprStandardGroup(resolvedSkas.standardGroup);
    setOprSubStandardCode(resolvedSkas.subStandardCode);
    if (Array.isArray(d.standards) && d.standards.length > 1) {
      setOprSokonganStandards(
        d.standards.slice(1, 3).map((s) => {
          const r = resolveSkasSelection(s.standardGroup, s.subStandardCode, d.pillar);
          return {
            standardGroup: r.standardGroup,
            subStandardCode: r.subStandardCode,
          };
        })
      );
    } else {
      setOprSokonganStandards([]);
    }
    setOprTitle(d.programTitle || '');
    setOprTarikh(d.tarikh || new Date().toISOString().slice(0, 10));
    setOprMasa(d.masa || '08:00 pagi – 12:00 tengah hari');
    setOprTempat(d.tempat || effectiveSchoolName);
    setOprSasaran(d.sasaran || 'Semua Guru & Murid');
    setOprRawNotes(d.rawNotes || '');
    setOprObjektifText((d.objektif || []).join('\n'));
    setOprPengisianText((d.pengisianAktiviti || []).join('\n'));
    setOprImpakText((d.impak || []).join('\n'));
    setOprRefleksiText((d.refleksiDanTindakanSusulan || []).join('\n'));
    const loadedPhotos = d.photos || [];
    setOprPhotos([loadedPhotos[0] || '', loadedPhotos[1] || '', loadedPhotos[2] || '']);
    setOprPreparedBy(d.preparedByName || '');
    setOprPreparedTitle(d.preparedByTitle || '');
    setActiveTab('OPR');
  };

  const resolveInvitedTeachersFromMemoDoc = (
    d: AISetiausahaDocument
  ): InvitedCommitteeTeacher[] => {
    if (Array.isArray(d.invitedTeachers) && d.invitedTeachers.length > 0) {
      return d.invitedTeachers;
    }
    const rawNames = Array.isArray(d.recipientNames) ? d.recipientNames : [];
    const rawIds = Array.isArray(d.recipientIds) ? d.recipientIds : [];
    if (rawNames.length > 0 || rawIds.length > 0) {
      const matched: InvitedCommitteeTeacher[] = [];
      const seen = new Set<string>();
      rawIds.forEach((rid) => {
        const t = teacherRoster.find((r) => r.id === rid);
        if (t && !seen.has(t.name.toUpperCase())) {
          seen.add(t.name.toUpperCase());
          const jkMatch = currentCommitteeMembers.find(
            (m) => m.teacherName.toUpperCase() === t.name.toUpperCase()
          );
          matched.push({
            teacherId: t.id,
            teacherName: t.name,
            committeeRole: jkMatch?.committeeRole || t.role || 'Ahli Jawatankuasa (AJK)',
          });
        }
      });
      rawNames.forEach((rname, idx) => {
        const cleanName = String(rname || '').trim();
        if (!cleanName || seen.has(cleanName.toUpperCase())) return;
        seen.add(cleanName.toUpperCase());
        const t = teacherRoster.find(
          (r) => r.name.trim().toUpperCase() === cleanName.toUpperCase()
        );
        const jkMatch = currentCommitteeMembers.find(
          (m) => m.teacherName.toUpperCase() === cleanName.toUpperCase()
        );
        matched.push({
          teacherId: t?.id || rawIds[idx] || `INV_${idx}`,
          teacherName: t?.name || cleanName,
          committeeRole: jkMatch?.committeeRole || t?.role || 'Ahli Jawatankuasa (AJK)',
        });
      });
      if (matched.length > 0) return matched;
    }
    return [];
  };

  const handleLoadSavedMemo = (d: AISetiausahaDocument) => {
    setMemoDocId(d.id.startsWith('makluman_ref_') ? '' : d.id);
    if (d.kodMySG) {
      const matched = portfolios.find((p) => p.kodMySG === d.kodMySG);
      if (matched) {
        setSelectedPillar(matched.pillar);
        setSelectedKodMySG(matched.kodMySG);
      }
    }
    setMemoTitle(d.programTitle || d.tajukMesyuarat || '');
    setMemoRujKami(d.rujKami ?? d.skpmCodeBadge ?? '');
    setMemoTarikhMesyuarat(
      d.tarikh || d.tarikhMesyuarat || new Date().toISOString().slice(0, 10)
    );
    setMemoMasa(d.masa || d.masaMesyuarat || '2:15 petang');
    setMemoTempat(d.tempat || d.tempatMesyuarat || 'Bilik Mesyuarat');
    const matchedPort = d.kodMySG ? portfolios.find((p) => p.kodMySG === d.kodMySG) : selectedPortfolio;
    if (d.preparedByName) {
      setMemoSetiausaha(d.preparedByName.toUpperCase());
    } else if (matchedPort?.assignedTeacherName) {
      setMemoSetiausaha(matchedPort.assignedTeacherName.toUpperCase());
    }
    if (d.preparedByTitle) {
      setMemoJawatanSetiausaha(d.preparedByTitle);
    } else if (matchedPort?.jawatanRasmi) {
      setMemoJawatanSetiausaha(matchedPort.jawatanRasmi);
    }
    const resolvedInvited = resolveInvitedTeachersFromMemoDoc(d);
    if (resolvedInvited.length > 0) {
      setMemoSelectedTeachers(resolvedInvited);
    }
    const rawAgendas =
      Array.isArray(d.agendaList) && d.agendaList.length > 0
        ? d.agendaList
        : Array.isArray(d.agendaFokusUtama)
        ? d.agendaFokusUtama
        : [];
    if (rawAgendas.length > 0) {
      const sanitized = cleanFokusAgendaText(rawAgendas);
      if (sanitized) setMemoFokusText(sanitized);
    }
    setActiveTab('MEMO');
  };

  // Requirement 2: Full restoration of saved Minit Mesyuarat including `rawNotes` agenda items & Borang Maklum Balas
  const handleLoadSavedMinit = (d: AISetiausahaDocument) => {
    setMinitDocId(d.id);
    setMinitSourceMemoId(d.sourceMemoId || '');
    const activePort =
      (d.kodMySG ? portfolios.find((p) => p.kodMySG === d.kodMySG) : undefined) ||
      selectedPortfolio ||
      portfolios[0];
    if (activePort) {
      setSelectedPillar(activePort.pillar);
      setSelectedKodMySG(activePort.kodMySG);
    }
    setMinitTitle(d.programTitle || d.tajukMesyuarat || '');
    setMinitRujKami(d.rujKami ?? d.skpmCodeBadge ?? '');
    setMinitTarikh(d.tarikh || d.tarikhMesyuarat || new Date().toISOString().slice(0, 10));
    setMinitMasa(d.masa || d.masaMesyuarat || '2:15 petang – 4:15 petang');
    setMinitTempat(d.tempat || d.tempatMesyuarat || 'Bilik Mesyuarat');
    setMinitPengerusi(d.pengerusi || `${principalName} (Guru Besar)`);
    setMinitPencatat(
      d.preparedByName
        ? d.preparedByTitle && !d.preparedByName.includes('(')
          ? `${d.preparedByName} (${d.preparedByTitle})`
          : d.preparedByName
        : `${currentUser?.name || 'SETIAUSAHA'} (${activePort?.jawatanRasmi || 'Setiausaha'})`
    );
    if (Array.isArray(d.attendanceList) && d.attendanceList.length > 0) {
      setMinitAttendance(d.attendanceList);
    } else if (Array.isArray(d.hadirNames) && d.hadirNames.length > 0) {
      const thbList = Array.isArray(d.tidakHadirBersebab) ? d.tidakHadirBersebab : [];
      const builtAtt: MinitAttendanceRecord[] = [
        ...d.hadirNames.map((n, i) => ({
          teacherId: `H_${i}`,
          teacherName: n,
          committeeRole: 'Ahli Mesyuarat',
          status: 'HADIR' as const,
        })),
        ...thbList.map((t, i) => ({
          teacherId: `THB_${i}`,
          teacherName: t.name,
          committeeRole: 'Ahli Mesyuarat',
          status: 'TIDAK_HADIR_BERSEBAB' as const,
          reason: t.sebab,
        })),
      ];
      setMinitAttendance(builtAtt);
    }
    const restoredAgendas = parseMinitAgendaItemsFromSavedDoc(
      d,
      activePort,
      d.academicYear || selectedAcademicYear
    );
    setMinitAgendaItems(restoredAgendas);
    setActiveTab('MINIT');
    setBannerMsg({
      type: 'info',
      text: `Minit "${d.programTitle || d.tajukMesyuarat}" (${restoredAgendas.length} agenda & Borang Maklum Balas) dibuka semula dengan lengkap.`,
    });
  };

  const handleCadangAgendaPintar = () => {
    if (!selectedPortfolio) return;
    const hintParts = memoAiHint
      .split(/[,;\n|]+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .map((h) => {
        const cap = h.charAt(0).toUpperCase() + h.slice(1);
        return /penyelarasan|pembentangan|perbincangan|analisis|semakan|persediaan/i.test(cap)
          ? cap
          : `Perbincangan & Penyelarasan: ${cap}`;
      });

    const defaultItems = [
      `Penyelarasan Takwim Tahunan & Ketetapan Pelaksanaan ${selectedPortfolio.jawatankuasaInduk} Sesi ${selectedAcademicYear}`,
      `Semakan Sasaran KPI, Pelan Strategik Organisasi (PSO) & Agihan Tugas Penyelaras / AJK (${selectedPortfolio.kodMySG})`,
      `Penyelarasan Pengumpulan Evidens One Page Report (OPR) bagi ${selectedPortfolio.skpmCodeDisplay}`,
      `Pengurusan Peruntukan Kewangan / PCG, Bahan Bantu Mengajar & Dokumentasi Fail Induk`,
    ];

    const merged = cleanFokusAgendaLines([...hintParts, ...defaultItems]);
    setMemoFokusText(merged.join('\n'));
    setBannerMsg({
      type: 'info',
      text: `Agenda fokus perbincangan bagi ${selectedPortfolio.jawatankuasaInduk} telah dijana (tanpa item wajib berulang).`,
    });
  };

  const handleToggleMemoTeacher = (teacher: { id: string; name: string; role: string }) => {
    const exists = memoSelectedTeachers.some(
      (t) => t.teacherName.toUpperCase() === teacher.name.toUpperCase()
    );
    if (exists) {
      setMemoSelectedTeachers((prev) =>
        prev.filter((t) => t.teacherName.toUpperCase() !== teacher.name.toUpperCase())
      );
    } else {
      const jkMatch = currentCommitteeMembers.find(
        (m) => m.teacherName.toUpperCase() === teacher.name.toUpperCase()
      );
      setMemoSelectedTeachers((prev) => [
        ...prev,
        {
          teacherId: teacher.id,
          teacherName: teacher.name,
          committeeRole: jkMatch?.committeeRole || teacher.role || 'Ahli Jawatankuasa (AJK)',
        },
      ]);
    }
  };

  const handleSaveMemo = async (syncMaklumanAndWhatsApp: boolean = false) => {
    if (!memoTitle.trim() || !selectedPortfolio) return;
    const fokusList = cleanFokusAgendaLines(memoFokusText);
    if (fokusList.length > 0) {
      setMemoFokusText(fokusList.join('\n'));
    }

    const resolvedSession = resolveDocumentSessions({
      title: memoTitle,
      agendaText: memoFokusText,
      tarikh: memoTarikhMesyuarat,
      fallbackYear: selectedAcademicYear,
    });

    const docId =
      memoDocId ||
      scopedDocId(
        effectiveSchoolCode,
        `memo_${resolvedSession.primaryYear}_${Date.now()}`
      );

    const isAllSelected =
      teacherRoster.length > 0 && memoSelectedTeachers.length >= teacherRoster.length;

    const memoSkas = resolveSkasSelection(
      selectedPortfolio.skpmBucket,
      selectedPortfolio.skpmCodeDisplay || selectedPortfolio.skpmStandardRef,
      selectedPortfolio.pillar
    );

    const payload: AISetiausahaDocument = {
      id: docId,
      docKind: 'MEMO',
      schoolCode: effectiveSchoolCode,
      academicYear: resolvedSession.primaryYear,
      academicYears: resolvedSession.academicYears,
      pillar: selectedPortfolio.pillar,
      kodMySG: selectedPortfolio.kodMySG,
      jawatankuasaInduk: selectedPortfolio.jawatankuasaInduk,
      jawatanRasmi: selectedPortfolio.jawatanRasmi,
      standardGroup: memoSkas.standardGroup,
      subStandardCode: memoSkas.subStandardCode,
      subStandardTitle: memoSkas.subStandardTitle,
      driveTargetFolderPath: memoSkas.driveTargetFolderPath,
      skpmBucket: selectedPortfolio.skpmBucket,
      rujKami: memoRujKami.trim(),
      skpmCodeBadge: memoRujKami.trim(),
      programTitle: memoTitle.trim().toUpperCase(),
      tajukMesyuarat: memoTitle.trim().toUpperCase(),
      tarikh: memoTarikhMesyuarat,
      tarikhMesyuarat: memoTarikhMesyuarat,
      masa: memoMasa,
      masaMesyuarat: memoMasa,
      tempat: memoTempat,
      tempatMesyuarat: memoTempat,
      pengerusi: `${memoPengerusi} (${memoJawatanPengerusi})`,
      agendaList: fokusList,
      agendaFokusUtama: fokusList,
      invitedTeachers: memoSelectedTeachers,
      recipientMode: isAllSelected ? 'ALL_TEACHERS' : 'COMMITTEE_ONLY',
      recipientIds: memoSelectedTeachers.map((t) => t.teacherId),
      recipientNames: memoSelectedTeachers.map((t) => t.teacherName),
      preparedByName: (
        memoSetiausaha.trim() ||
        selectedPortfolio.assignedTeacherName ||
        currentUser?.name ||
        'SETIAUSAHA'
      ).toUpperCase(),
      preparedByTitle:
        memoJawatanSetiausaha.trim() || selectedPortfolio.jawatanRasmi,
      createdAt: memoTarikhSurat || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'ai_setiausaha_documents', docId), deepSanitizeFirestore(payload), {
      merge: true,
    });
    setMemoDocId(docId);

    // If linked to a Kawalan Program, mark Memo checklist step done & move PLAN -> DO
    if (linkedKawalanProgramId) {
      try {
        const nowIso = new Date().toISOString();
        const progRef = doc(db, 'kawalan_programs', linkedKawalanProgramId);
        const progSnap = await getDoc(progRef);
        if (progSnap.exists()) {
          const pData: any = progSnap.data();
          const updatedChecklist = Array.isArray(pData.checklist)
            ? pData.checklist.map((item: any) =>
                item.stepKey === 'MEMO'
                  ? {
                      ...item,
                      done: true,
                      completedAt: nowIso,
                      completedBy: currentUser?.name || payload.preparedByName || 'Guru',
                      linkedDocId: docId,
                    }
                  : item
              )
            : [];
          const nextStage = pData.pdcaStage === 'PLAN' ? 'DO' : pData.pdcaStage;
          await setDoc(
            progRef,
            deepSanitizeFirestore({
              linkedMemoDocId: docId,
              checklist: updatedChecklist,
              pdcaStage: nextStage,
              updatedAt: nowIso,
            }),
            { merge: true }
          );
        }
      } catch (err) {
        console.warn('Auto-update Kawalan Program on Memo save:', err);
      }
    }

    if (syncMaklumanAndWhatsApp) {
      const maklumanId = scopedDocId(effectiveSchoolCode, `makluman_memo_${docId}`);
      const nowIso = new Date().toISOString();
      const tindakanSummary = isAllSelected
        ? 'SEMUA GURU'
        : `${selectedPortfolio.jawatankuasaInduk} (${memoSelectedTeachers
            .map((t) => t.teacherName)
            .join(', ')})`;
      const fokusDesc =
        fokusList.length > 0
          ? `Agenda Fokus: ${fokusList.join(' • ')}`
          : `Mesyuarat Rasmi ${selectedPortfolio.jawatankuasaInduk}`;

      await setDoc(
        doc(db, 'makluman_tasks', maklumanId),
        deepSanitizeFirestore({
          id: maklumanId,
          schoolCode: effectiveSchoolCode,
          academicYear: resolvedSession.primaryYear,
          academicYears: resolvedSession.academicYears,
          title: payload.programTitle,
          description: fokusDesc,
          domain: selectedPortfolio.pillar,
          pillar: selectedPortfolio.pillar,
          category: 'MESYUARAT',
          source: 'AD_HOC',
          kodMySG: selectedPortfolio.kodMySG,
          jawatankuasaInduk: selectedPortfolio.jawatankuasaInduk,
          dueDate: memoTarikhMesyuarat,
          dueTime: memoMasa,
          masa: memoMasa,
          location: memoTempat,
          venue: memoTempat,
          rujKami: memoRujKami,
          tindakanLabel: tindakanSummary,
          priority: 'TINGGI',
          targetType: isAllSelected ? 'SEMUA_GURU' : 'GURU_TERPILIH',
          targetTeacherIds: memoSelectedTeachers.map((t) => t.teacherId),
          invitedTeachers: memoSelectedTeachers,
          targetTeachers: memoSelectedTeachers.map((t) => t.teacherName),
          agendaList: fokusList,
          sourceMemoId: docId,
          completions: {},
          whatsappLogs: {},
          createdByTeacherId: String(
            (currentUser as any)?.id || (currentUser as any)?.teacherId || 'SETIAUSAHA'
          ),
          createdByName: payload.preparedByName,
          createdAt: nowIso,
          updatedAt: nowIso,
        }),
        { merge: true }
      );

      const waText = [
        `*[MEMO PANGGILAN MESYUARAT RASMI — ${effectiveSchoolName} (${resolvedSession.badgeLabel})]*`,
        `*Teras:* ${selectedPortfolio.pillar} (${selectedPortfolio.jawatankuasaInduk})`,
        `*Ruj. Kami:* ${memoRujKami}`,
        `*Tajuk:* ${payload.programTitle}`,
        `*Tarikh:* ${memoTarikhMesyuarat}`,
        `*Masa:* ${memoMasa}`,
        `*Tempat:* ${memoTempat}`,
        `*Pengerusi:* ${memoPengerusi} (${memoJawatanPengerusi})`,
        ``,
        `*Senarai Penerima / Ahli Dijemput (${memoSelectedTeachers.length} orang):*`,
        ...(memoSelectedTeachers.length > 0
          ? memoSelectedTeachers.map(
              (t, i) => `${i + 1}. ${t.teacherName} (${t.committeeRole})`
            )
          : ['Semua Guru & Ahli Jawatankuasa Berkenaan']),
        ``,
        `*Agenda Fokus Mesyuarat:*`,
        ...fokusList.map((f, i) => `2.4.${i + 1} ${f}`),
        ``,
        `*Disediakan oleh:* ${payload.preparedByName} (${payload.preparedByTitle})`,
      ].join('\n');

      // Copy to clipboard with synchronous textarea fallback
      let copiedOk = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(waText);
          copiedOk = true;
        }
      } catch {
        copiedOk = false;
      }
      if (!copiedOk && typeof document !== 'undefined') {
        try {
          const ta = document.createElement('textarea');
          ta.value = waText;
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          copiedOk = true;
        } catch {
          // ignore fallback error
        }
      }

      // Resolve phone numbers for each invited recipient from `personnel` or `OFFICIAL_TEACHERS`
      const formatWaPhone = (raw?: string): string => {
        if (!raw) return '';
        const digits = String(raw).replace(/\D/g, '');
        if (!digits) return '';
        if (digits.startsWith('60')) return digits;
        if (digits.startsWith('0')) return `6${digits}`;
        return `60${digits}`;
      };

      const recipientContacts = memoSelectedTeachers.map((inv) => {
        const invNameUp = inv.teacherName.trim().toUpperCase();
        const pMatch = personnel.find(
          (p) =>
            String(p.name || '').trim().toUpperCase() === invNameUp ||
            String(p.id || '') === inv.teacherId
        );
        const otMatch = OFFICIAL_TEACHERS.find(
          (ot) => String(ot.name || '').trim().toUpperCase() === invNameUp
        );
        const rawPhone =
          (pMatch as any)?.phone ||
          (pMatch as any)?.mobilePhone ||
          (otMatch as any)?.phone ||
          '';
        return {
          teacherId: inv.teacherId,
          teacherName: inv.teacherName,
          committeeRole: inv.committeeRole,
          phone: formatWaPhone(rawPhone),
        };
      });

      setWaTextCopied(copiedOk);
      setMemoWaModalData({
        title: payload.programTitle,
        pillar: selectedPortfolio.pillar,
        jawatankuasaInduk: selectedPortfolio.jawatankuasaInduk,
        tarikh: memoTarikhMesyuarat,
        masa: memoMasa,
        tempat: memoTempat,
        sessionLabel: resolvedSession.badgeLabel,
        waText,
        recipients: recipientContacts,
      });

      await loadHubData();
      setBannerMsg({
        type: 'success',
        text: `✅ Memo "${payload.programTitle}" telah dihantar ke Paparan Makluman (${selectedPortfolio.pillar}) bagi ${memoSelectedTeachers.length} guru & panel penghantaran WhatsApp telah dibuka!`,
      });
    } else {
      await loadHubData();
      setBannerMsg({
        type: 'success',
        text: `Memo Panggilan "${payload.programTitle}" telah disimpan di bawah Teras ${selectedPortfolio.pillar} (${resolvedSession.badgeLabel} • ${memoSelectedTeachers.length} penerima).`,
      });
    }
  };

  const handleImportMemoIntoMinit = (memo: AISetiausahaDocument) => {
    setMinitDocId('');
    setMinitSourceMemoId(memo.id);
    if (memo.kodMySG) {
      const matched = portfolios.find((p) => p.kodMySG === memo.kodMySG);
      if (matched) {
        setSelectedPillar(matched.pillar);
        setSelectedKodMySG(matched.kodMySG);
      }
    }
    const safeMemoTitle = String(
      memo.programTitle || memo.tajukMesyuarat || 'MESYUARAT JAWATANKUASA'
    ).trim();
    setMinitTitle(
      safeMemoTitle.toUpperCase().startsWith('MINIT')
        ? safeMemoTitle
        : `MINIT ${safeMemoTitle}`
    );
    setMinitRujKami(memo.rujKami ?? memo.skpmCodeBadge ?? '');
    setMinitTarikh(
      memo.tarikh || memo.tarikhMesyuarat || new Date().toISOString().slice(0, 10)
    );
    setMinitMasa(memo.masa || memo.masaMesyuarat || '2:15 petang – 4:15 petang');
    setMinitTempat(memo.tempat || memo.tempatMesyuarat || 'Bilik Mesyuarat');
    setMinitPengerusi(memo.pengerusi || `${principalName} (Guru Besar)`);
    setMinitPencatat(
      `${memo.preparedByName || currentUser?.name || 'SETIAUSAHA'} (${
        memo.preparedByTitle || 'Setiausaha'
      })`
    );

    // STRICT 1-TO-1 ATTENDEE FILTERING FROM MEMO PANGGILAN TO MINIT MESYUARAT
    const resolvedFromMemo = resolveInvitedTeachersFromMemoDoc(memo);
    const memoInvited =
      resolvedFromMemo.length > 0 ? resolvedFromMemo : currentCommitteeMembers;

    setMinitAttendance(
      memoInvited.map((inv) => ({
        teacherId: inv.teacherId,
        teacherName: inv.teacherName,
        committeeRole: inv.committeeRole,
        status: 'HADIR',
      }))
    );

    const activePort =
      portfolios.find((p) => p.kodMySG === memo.kodMySG) ||
      selectedPortfolio ||
      portfolios[0];
    const rawMemoAgendas =
      Array.isArray(memo.agendaList) && memo.agendaList.length > 0
        ? memo.agendaList
        : Array.isArray(memo.agendaFokusUtama)
        ? memo.agendaFokusUtama
        : [];
    const fokusFromMemo = cleanFokusAgendaLines(rawMemoAgendas);
    if (fokusFromMemo.length > 0) {
      setMemoFokusText(fokusFromMemo.join('\n'));
    }
    const sessionBadge =
      Array.isArray(memo.academicYears) && memo.academicYears.length > 0
        ? memo.academicYears.join(' & ')
        : memo.academicYear || selectedAcademicYear;

    // Requirement 4: Expand each Memo Fokus item into individual numbered Minit cards (5.0, 6.0, 7.0, 8.0, 9.0...)
    const builtAgendas = buildMinitAgendaItemsFromFokusList(
      activePort,
      sessionBadge,
      fokusFromMemo
    );
    setMinitAgendaItems(builtAgendas);
    setActiveTab('MINIT');
    setBannerMsg({
      type: 'success',
      text: `Memo "${memo.programTitle}" (Sesi ${sessionBadge}) diimport! ${fokusFromMemo.length} Fokus dipecahkan kepada kad agenda 5.0–${4 + Math.max(1, fokusFromMemo.length)}.0 & kehadiran ditapis 1-ke-1 (${memoInvited.length} ahli).`,
    });
  };

  const handleFormalizeAllMinitPKPA = () => {
    if (!selectedPortfolio) return;
    setMinitAgendaItems((prev) =>
      prev.map((item, idx) => formalizeSinglePKPAItem(item, selectedPortfolio, idx))
    );
    setBannerMsg({
      type: 'success',
      text: 'Semua butiran agenda telah diformalisasikan mengikut format rasmi PKPA Bil. 2/1991!',
    });
  };

  const handleSaveMinitPKPA = async () => {
    if (!minitTitle.trim() || !selectedPortfolio) return;
    const agendaCombinedText = minitAgendaItems
      .map((a) => `${a.title} ${a.rawKeywords} ${a.formalText}`)
      .join(' ');
    const resolvedSession = resolveDocumentSessions({
      title: minitTitle,
      agendaText: agendaCombinedText,
      tarikh: minitTarikh,
      fallbackYear: selectedAcademicYear,
    });
    const docId =
      minitDocId ||
      scopedDocId(
        effectiveSchoolCode,
        `minit_${resolvedSession.primaryYear}_${Date.now()}`
      );
    const minitSkas = resolveSkasSelection(
      selectedPortfolio.skpmBucket,
      selectedPortfolio.skpmCodeDisplay || selectedPortfolio.skpmStandardRef,
      selectedPortfolio.pillar
    );
    const payload: AISetiausahaDocument = {
      id: docId,
      docKind: 'MINIT',
      sourceMemoId: minitSourceMemoId || undefined,
      schoolCode: effectiveSchoolCode,
      academicYear: resolvedSession.primaryYear,
      academicYears: resolvedSession.academicYears,
      pillar: selectedPortfolio.pillar,
      kodMySG: selectedPortfolio.kodMySG,
      jawatankuasaInduk: selectedPortfolio.jawatankuasaInduk,
      jawatanRasmi: selectedPortfolio.jawatanRasmi,
      standardGroup: minitSkas.standardGroup,
      subStandardCode: minitSkas.subStandardCode,
      subStandardTitle: minitSkas.subStandardTitle,
      driveTargetFolderPath: minitSkas.driveTargetFolderPath,
      skpmBucket: selectedPortfolio.skpmBucket,
      rujKami: minitRujKami.trim(),
      skpmCodeBadge: minitRujKami.trim(),
      programTitle: minitTitle.trim().toUpperCase(),
      tarikh: minitTarikh,
      masa: minitMasa,
      tempat: minitTempat,
      pengerusi: minitPengerusi,
      attendanceList: minitAttendance,
      rawNotes: JSON.stringify(minitAgendaItems),
      agendaList: minitAgendaItems.map((a) => `${a.bil} ${a.title}: ${a.formalText}`),
      preparedByName: minitPencatat || (currentUser?.name || 'SETIAUSAHA').toUpperCase(),
      preparedByTitle: selectedPortfolio.jawatanRasmi,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'ai_setiausaha_documents', docId), deepSanitizeFirestore(payload), {
      merge: true,
    });
    setMinitDocId(docId);
    await loadHubData();
    setBannerMsg({
      type: 'success',
      text: `Minit Mesyuarat PKPA Bil. 2/1991 & Borang Maklum Balas berjaya disimpan di bawah ${resolvedSession.badgeLabel}! Menyegerak ke Google Drive Sekolah...`,
    });
    void handleSyncSavedDocToDrive(
      payload,
      'ai-setiausaha-minit-sheet',
      `Minit Mesyuarat PKPA Bil. 2/1991 "${payload.programTitle}" disimpan (${resolvedSession.badgeLabel})`
    );
  };

  const handleDeleteDocument = async (id: string) => {
    await deleteDoc(doc(db, 'ai_setiausaha_documents', id));
    if (oprDocId === id) setOprDocId('');
    if (memoDocId === id) setMemoDocId('');
    if (minitDocId === id) setMinitDocId('');
    await loadHubData();
  };

  // Compute selected teacher's Penyelaras + AJK portfolios for Tab 4 (Surat Lantikan MySG)
  const selectedTeacherLantikanSummary = useMemo(() => {
    const targetName = (lantikanTeacherKey || '').trim().toUpperCase();
    const penyelarasRoles = portfolios.filter(
      (p) => (p.assignedTeacherName || '').trim().toUpperCase() === targetName
    );
    const ahliRoles = portfolios.filter((p) =>
      (p.ahliList || []).some(
        (a) => (a.teacherName || '').trim().toUpperCase() === targetName
      )
    );
    const penyelarasMata = penyelarasRoles.reduce((acc, r) => acc + (Number(r.mataBeban) || 0), 0);
    const ahliMata = ahliRoles.length * 1;
    const totalMata = penyelarasMata + ahliMata;
    return {
      teacherName: targetName || 'NAMA GURU',
      penyelarasRoles,
      ahliRoles,
      penyelarasMata,
      ahliMata,
      totalMata,
    };
  }, [portfolios, lantikanTeacherKey]);

  const appointedTeachersForBatch = useMemo(() => {
    const radar = computeTeacherWorkloadRadar(portfolios, personnel);
    const withRoles = radar.filter((r) => r.positionCount > 0 || r.ahliCount > 0);
    const baseList = withRoles.length > 0 ? withRoles : radar;
    if (userRbacScope.tier === 'GURU' && userRbacScope.userNameUp) {
      const own = baseList.filter(
        (r) =>
          r.teacherName.trim().toUpperCase() === userRbacScope.userNameUp ||
          (userRbacScope.personIdUp && r.teacherId.trim().toUpperCase() === userRbacScope.personIdUp)
      );
      return own.length > 0 ? own : baseList;
    }
    return baseList;
  }, [portfolios, personnel, userRbacScope]);

  const isCurrentSession =
    selectedAcademicYear === '2026' || selectedAcademicYear.startsWith('2026');

  const aiSetiausahaCards: Array<{
    id: AISetiausahaTab;
    title: string;
    subtitle: string;
    icon: typeof FileText;
    iconBoxClass: string;
    accentTextClass: string;
    kickerText: string;
    accent: string;
  }> = [
    {
      id: 'OPR',
      title: '1. OPR Pintar SKPM',
      subtitle: 'Poster A4 One Page Report + 3 Foto Bulat & Radar SKPM',
      icon: FileText,
      iconBoxClass: 'bg-teal-500/15 border-teal-500/30 text-teal-400',
      accentTextClass: 'text-teal-400',
      kickerText: 'SKPM / SKAS',
      accent: 'from-teal-600/25 to-emerald-900/20 border-teal-500/70 text-teal-300',
    },
    {
      id: 'MEMO',
      title: '2. Memo Mesyuarat',
      subtitle: 'Surat Panggilan Rasmi KPM + Segerak Makluman & WhatsApp',
      icon: Mail,
      iconBoxClass: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400',
      accentTextClass: 'text-indigo-400',
      kickerText: 'PKPA & WhatsApp',
      accent: 'from-indigo-600/25 to-blue-900/20 border-indigo-500/70 text-indigo-300',
    },
    {
      id: 'MINIT',
      title: '3. Minit PKPA 2/1991',
      subtitle: 'Import Memo + Formalisasi AI + Borang Maklum Balas',
      icon: ClipboardCheck,
      iconBoxClass: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
      accentTextClass: 'text-amber-400',
      kickerText: 'Mesyuarat',
      accent: 'from-amber-600/25 to-orange-900/20 border-amber-500/70 text-amber-300',
    },
    {
      id: 'LANTIKAN',
      title: '4. Surat Lantikan MySG',
      subtitle: 'Lantikan Bersepadu Guru + Keratan Akuan Penerimaan',
      icon: Award,
      iconBoxClass: 'bg-purple-500/15 border-purple-500/30 text-purple-400',
      accentTextClass: 'text-purple-400',
      kickerText: '79 Portfolio',
      accent: 'from-purple-600/25 to-fuchsia-900/20 border-purple-500/70 text-purple-300',
    },
    {
      id: 'SIJIL',
      title: '5. Penjana Sijil Rasmi',
      subtitle: '6 Templat Vektor HD + 4 Jenis Sijil & Cetakan Pukal A4',
      icon: Sparkles,
      iconBoxClass: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
      accentTextClass: 'text-rose-400',
      kickerText: 'HD Vektor',
      accent: 'from-rose-600/25 to-amber-900/20 border-amber-500/70 text-amber-300',
    },
  ];
  const activeAiCardMeta =
    aiSetiausahaCards.find((c) => c.id === activeTab) || aiSetiausahaCards[0];

  return (
    <div className="space-y-6">
      {modularMode && onBackToMainDashboard && (
        <div className="print:hidden">
          <ModuleBreadcrumbBar
            parentLabel={showModuleHub ? parentModuleLabel : 'AI Setiausaha'}
            currentLabel={showModuleHub ? 'Hab Dokumentasi AI Setiausaha' : activeAiCardMeta.title}
            onBackToHome={onBackToMainDashboard}
            onBackToParent={
              showModuleHub ? onBackToParentModule : () => setShowModuleHub(true)
            }
          />
        </div>
      )}
      {/* ====================================================================
          1. TOP HEADER BANNER & SUB-MODULE CARDS
         ==================================================================== */}
      <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div className="space-y-2">
            {/* Top Badges Row */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-indigo-950/90 border border-indigo-500/50 text-indigo-300 text-[11px] font-black uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>AI SETIAUSAHA SEKOLAH • KPM</span>
              </span>

              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 text-[11px] font-black uppercase tracking-wide">
                <span>
                  {effectiveSchoolName} ({effectiveSchoolCode})
                </span>
              </span>

              {/* Interactive Sesi 2026 / 2027 Selector */}
              <div className="inline-flex items-center gap-1.5 bg-slate-950 border border-amber-500/40 px-3 py-1 rounded-xl text-[11px] font-black text-white">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-slate-400">Sesi:</span>
                <select
                  value={selectedAcademicYear}
                  onChange={(e) => {
                    if (e.target.value === '__ADD_NEW__') {
                      setShowNewYearInput(true);
                      return;
                    }
                    setSelectedAcademicYear(e.target.value);
                  }}
                  className="bg-slate-900 text-amber-300 border border-slate-700 rounded-lg px-2 py-0.5 text-[11px] font-black outline-none cursor-pointer"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      Sesi {yr}
                    </option>
                  ))}
                  <option value="__ADD_NEW__">+ Sesi Baharu...</option>
                </select>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                    isCurrentSession
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                      : 'bg-amber-950 text-amber-300 border border-amber-700/60'
                  }`}
                >
                  {isCurrentSession ? 'Sesi Semasa' : 'Perancangan'}
                </span>
              </div>

              {showNewYearInput && (
                <div className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-xl p-1">
                  <input
                    type="text"
                    value={newYearStr}
                    onChange={(e) => setNewYearStr(e.target.value)}
                    placeholder="cth: 2029"
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-0.5 text-xs text-white font-bold w-24"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomYear}
                    className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white text-xs font-black cursor-pointer"
                  >
                    Pilih
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewYearInput(false)}
                    className="text-slate-400 hover:text-white text-xs px-1 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>

            {/* Title & Subtitle */}
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              Hab Dokumentasi Rasmi AI Setiausaha (SKPM &amp; MySG)
            </h1>
            <p className="text-xs text-slate-400 max-w-4xl leading-relaxed">
              Penjana bersepadu Poster OPR SKPM Kualiti@Sekolah, Memo Panggilan Mesyuarat PKPA Bil. 2/1991 + Borang Maklum Balas, dan Surat Lantikan Jawatankuasa MySG (79 portfolio rasmi).
            </p>
          </div>

          {/* Right Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowArchiveDrawer((prev) => !prev)}
              className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-teal-300 text-xs font-black uppercase tracking-wider flex items-center gap-2 cursor-pointer transition"
            >
              <Archive className="w-4 h-4 text-teal-400" />
              <span>ARKIB DOKUMEN SEKOLAH ({allDocs.length})</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setSppkModalData({
                  programName: oprTitle || selectedPortfolio?.jawatankuasaInduk || '',
                  organizer: effectiveSchoolName,
                  date: oprTarikh,
                  masa: oprMasa,
                  venue: oprTempat,
                  level: 'Daerah',
                  unit: selectedPortfolio?.jawatankuasaInduk || '',
                })
              }
              className="px-3.5 py-2 rounded-xl bg-indigo-950/90 hover:bg-indigo-900 border border-indigo-500/60 text-indigo-200 text-xs font-black flex items-center gap-1.5 cursor-pointer transition"
            >
              <ClipboardList className="w-4 h-4 text-indigo-400" />
              <span>Borang SPPK 1-3</span>
            </button>

            <button
              type="button"
              onClick={loadHubData}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin text-amber-400' : ''}`} />
              <span>Muat Semula</span>
            </button>
          </div>
        </div>

        {/* Collapsible School Document Archive Drawer */}
        {showArchiveDrawer && (
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="text-xs font-black uppercase tracking-wider text-teal-300">
                  Arkib Dokumen Rasmi Sekolah — {archiveSessionScope === 'ALL' ? 'Semua Sesi' : `Sesi ${selectedAcademicYear}`} ({allDocs.length} Dokumen)
                </div>
                <div className="inline-flex bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setArchiveSessionScope('CURRENT')}
                    className={`px-2.5 py-1 rounded-md text-[10px] font-black cursor-pointer transition ${
                      archiveSessionScope === 'CURRENT'
                        ? 'bg-teal-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Sesi {selectedAcademicYear}
                  </button>
                  <button
                    type="button"
                    onClick={() => setArchiveSessionScope('ALL')}
                    className={`px-2.5 py-1 rounded-md text-[10px] font-black cursor-pointer transition ${
                      archiveSessionScope === 'ALL'
                        ? 'bg-teal-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Semua Sesi
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowArchiveDrawer(false)}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Tutup ✕
              </button>
            </div>
            {allDocs.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">
                Tiada dokumen disimpan bagi {archiveSessionScope === 'ALL' ? 'Semua Sesi' : `Sesi ${selectedAcademicYear}`} buat masa ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto">
                {allDocs.map((d, i) => {
                  const docSessions =
                    Array.isArray(d.academicYears) && d.academicYears.length > 0
                      ? d.academicYears
                      : [d.academicYear || selectedAcademicYear];
                  const isMaklumanBridge = String(d.id || '').startsWith('MAKLUMAN_MEMO_');
                  return (
                    <div
                      key={`${d.id}_${i}`}
                      onClick={() => {
                        if (d.docKind === 'OPR') handleLoadSavedOPR(d);
                        else if (d.docKind === 'MEMO') handleLoadSavedMemo(d);
                        else if (d.docKind === 'MINIT') handleLoadSavedMinit(d);
                        setShowModuleHub(false);
                      }}
                      className="p-3 rounded-xl bg-slate-900 border border-slate-800 hover:border-teal-500/60 cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/50 text-[9px] font-black">
                            {isMaklumanBridge ? 'MAKLUMAN • MEMO' : d.docKind}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-black border ${
                              docSessions.length > 1
                                ? 'bg-amber-950/90 text-amber-300 border-amber-600/60'
                                : 'bg-teal-950/80 text-teal-300 border-teal-700/50'
                            }`}
                          >
                            Sesi {docSessions.join(' & ')}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">{d.tarikh}</span>
                        </div>
                        <div className="text-xs font-bold text-white truncate mt-1">
                          {d.programTitle}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          {(d.driveFolderUrl || d.driveFileUrl) && (
                            <a
                              href={d.driveFileUrl || d.driveFolderUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="px-2 py-0.5 rounded-md bg-emerald-950/90 hover:bg-emerald-900 text-emerald-300 border border-emerald-600/60 text-[10px] font-black inline-flex items-center gap-1 transition"
                            >
                              <span>📂 Buka di Google Drive Sekolah</span>
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={syncingDriveDocId === d.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleSyncSavedDocToDrive(d);
                            }}
                            className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50"
                          >
                            <span>
                              {syncingDriveDocId === d.id
                                ? '⏳ Menyegerak...'
                                : '☁️ Hantar ke Drive Sekolah'}
                            </span>
                          </button>
                        </div>
                      </div>
                      {!isMaklumanBridge && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteDocument(d.id);
                          }}
                          className="text-slate-500 hover:text-rose-400 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Legacy 5 Module Switcher Cards when NOT in modularMode */}
        {!modularMode && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {aiSetiausahaCards.map((card) => {
              const Icon = card.icon;
              const isActive = activeTab === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveTab(card.id)}
                  className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 ${
                    isActive
                      ? `bg-gradient-to-br ${card.accent} shadow-lg ring-1 ring-white/15`
                      : 'bg-slate-950/90 border-slate-800 hover:border-slate-700 text-slate-300'
                  }`}
                >
                  <div
                    className={`p-2.5 rounded-xl shrink-0 ${
                      isActive ? 'bg-white/10 text-white' : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black uppercase tracking-wide text-white">
                      {card.title}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      {card.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Modular Hub Grid (Shown when modularMode && showModuleHub) */}
      {modularMode && showModuleHub && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 print:hidden">
          {aiSetiausahaCards.map((card) => (
            <ModularCard
              key={card.id}
              title={card.title}
              description={card.subtitle}
              icon={card.icon}
              iconBoxClass={card.iconBoxClass}
              accentTextClass={card.accentTextClass}
              kickerText={card.kickerText}
              actionLabel="Buka Penjana"
              onClick={() => {
                setActiveTab(card.id);
                setShowModuleHub(false);
              }}
            />
          ))}
        </div>
      )}

      {/* Status Banner */}
      {bannerMsg && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-950/80 border-emerald-600/60 text-emerald-200'
              : bannerMsg.type === 'error'
              ? 'bg-rose-950/80 border-rose-600/60 text-rose-200'
              : 'bg-indigo-950/80 border-indigo-600/60 text-indigo-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{bannerMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* ====================================================================
          2. SHARED 2-LEVEL STRUCTURED SELECTOR & ACTIVE MODULE BODY
         ==================================================================== */}
      {!(modularMode && showModuleHub) && (
      <div className="space-y-6">
      {activeTab !== 'SIJIL' && (
      <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="text-[11px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <Layers className="w-4 h-4" />
            <span>PEMILIH BERSTRUKTUR 2-PERINGKAT (TERAS MySG &rarr; JAWATANKUASA / UNIT)</span>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-950 border border-emerald-700/60 text-emerald-300 text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>SSOT Disegerak &bull; Sesi {selectedAcademicYear}</span>
          </span>
        </div>

        {visiblePortfolios.length === 0 ? (
          <div className="p-4 rounded-2xl bg-amber-950/70 border border-amber-500/60 text-amber-200 text-xs font-bold flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0" />
            <span>
              Anda belum dilantik sebagai Penyelaras atau Ahli dalam mana-mana Jawatankuasa MySG bagi sesi ini.
            </span>
          </div>
        ) : (
          <>
            {/* Level 1 Pillar Pills (filtered by RBAC visiblePillars) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {[
                {
                  id: 'PENTADBIRAN' as MySGPillar,
                  label: `1. PENTADBIRAN & PENGURUSAN (${pillarCounts.PENTADBIRAN})`,
                },
                {
                  id: 'KURIKULUM' as MySGPillar,
                  label: `2. KURIKULUM & AKADEMIK (${pillarCounts.KURIKULUM})`,
                },
                {
                  id: 'HEM' as MySGPillar,
                  label: `3. HAL EHWAL MURID (HEM) (${pillarCounts.HEM})`,
                },
                {
                  id: 'KOKURIKULUM' as MySGPillar,
                  label: `4. KOKURIKULUM & KOAKADEMIK (${pillarCounts.KOKURIKULUM})`,
                },
              ]
                .filter((pil) => visiblePillars.includes(pil.id))
                .map((pil) => {
                  const active = selectedPillar === pil.id;
                  return (
                    <button
                      key={pil.id}
                      type="button"
                      onClick={() => {
                        setSelectedPillar(pil.id);
                        const firstInPillar = visiblePortfolios.find((p) => p.pillar === pil.id);
                        if (firstInPillar) {
                          setSelectedKodMySG(firstInPillar.kodMySG);
                          setOprDocId('');
                          setMemoDocId('');
                          setMinitDocId('');
                          setMinitSourceMemoId('');
                        }
                      }}
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wide border transition cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-400 shadow-md shadow-indigo-600/25'
                          : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      {pil.label}
                    </button>
                  );
                })}
            </div>

            {/* Level 2 Dropdown + Right Info Card */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-6 bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col justify-center space-y-2">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  PERINGKAT 2: PILIH JAWATANKUASA / PANITIA / UNIT ({pillarPortfolios.length} PORTFOLIO)
                </label>
                <select
                  value={selectedPortfolio?.kodMySG || ''}
                  onChange={(e) => {
                    setSelectedKodMySG(e.target.value);
                    setOprDocId('');
                    setMemoDocId('');
                    setMinitDocId('');
                    setMinitSourceMemoId('');
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-white outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {pillarPortfolios.map((item, idx) => (
                    <option key={`${item.kodMySG}_${idx}`} value={item.kodMySG}>
                      [{item.kodMySG}] {item.jawatanRasmi} — {item.jawatankuasaInduk}
                    </option>
                  ))}
                </select>
              </div>

              {/* Right Info Card */}
              {selectedPortfolio && (
                <div className="lg:col-span-6 bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-indigo-950 border border-indigo-600/60 text-indigo-300 text-[10px] font-mono font-black">
                        {selectedPortfolio.kodMySG}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-lg bg-teal-950 border border-teal-600/60 text-teal-300 text-[10px] font-black uppercase">
                        {selectedPortfolio.skpmCodeDisplay}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-amber-950/80 border border-amber-700/50 text-amber-300 text-[10px] font-black">
                        {selectedPortfolio.tahapBeban} ({selectedPortfolio.mataBeban} Mata)
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-black text-white uppercase">
                      {selectedPortfolio.jawatankuasaInduk} &bull;{' '}
                      <span className="text-amber-300">{selectedPortfolio.jawatanRasmi}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {selectedPortfolio.perincianTugas}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>
                        <strong className="text-teal-400">Penyelaras MySG:</strong>{' '}
                        <span className="text-white font-bold">
                          {selectedPortfolio.assignedTeacherName || 'Belum Dilantik (Master Data)'}
                        </span>
                      </span>
                      <span>
                        <strong className="text-indigo-400">Ahli Jawatankuasa (AJK):</strong>{' '}
                        <span className="text-white font-bold">
                          {(selectedPortfolio.ahliList || []).length} orang
                        </span>
                        {(selectedPortfolio.ahliList || []).length > 0 && (
                          <span className="text-slate-400 ml-1">
                            ({(selectedPortfolio.ahliList || []).map((a) => a.teacherName).join(', ')})
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      )}

      {/* ====================================================================
          TAB 5 — 5. PENJANA SIJIL RASMI (6 TEMPLAT VEKTOR HD + CETAKAN PUKAL)
         ==================================================================== */}
      {activeTab === 'SIJIL' && (
        <ModuleSijil
          currentUser={currentUser}
          schoolSettings={schoolSettings}
          personnel={personnel}
          effectiveSchoolCode={effectiveSchoolCode}
          effectiveSchoolName={effectiveSchoolName}
          effectiveSchoolLogo={effectiveSchoolLogo}
          selectedAcademicYear={selectedAcademicYear}
          principalName={principalName}
          prefillData={sijilExternalPrefill}
          onArchiveSuccess={() => {
            void loadHubData();
          }}
        />
      )}

      {/* ====================================================================
          3. TAB 1 — 1. OPR PINTAR SKPM (EXACT SKPM KUALITI@SEKOLAH POSTER)
         ==================================================================== */}
      {activeTab === 'OPR' && selectedPortfolio && (
        <div className="space-y-5">
          {/* Radar Evidens SKPM Kualiti@Sekolah Filter Bar + Sub-Standard Grouped Archive */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-black uppercase tracking-wider text-teal-300 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>RADAR EVIDENS SKPM KUALITI@SEKOLAH — SESI {selectedAcademicYear}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {['Semua', 'Std 1', 'Std 2', 'Std 3.1', 'Std 3.2', 'Std 3.3', 'Std 4', 'Std 5'].map(
                  (bucket) => (
                    <button
                      key={bucket}
                      type="button"
                      onClick={() => setSkpmRadarFilter(bucket)}
                      className={`px-3 py-1 rounded-xl text-[11px] font-black transition cursor-pointer ${
                        skpmRadarFilter === bucket
                          ? 'bg-teal-500 text-slate-950 shadow'
                          : 'bg-slate-950 text-slate-300 border border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {bucket} ({skpmRadarCounts.counts[bucket] || 0})
                    </button>
                  )
                )}
              </div>
            </div>

            {groupedRadarOprBySubStandard.length > 0 ? (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {groupedRadarOprBySubStandard.map((grp) => (
                  <div
                    key={grp.subStandardCode}
                    className="bg-slate-950/90 border border-slate-800 rounded-xl p-2.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-teal-500/20 text-teal-300 border border-teal-500/40 text-[10px] font-black font-mono">
                          {grp.standardGroup} &bull; {grp.subStandardCode}
                        </span>
                        <span className="text-[11px] font-extrabold text-white">
                          {grp.dropdownLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {grp.folderUrl ? (
                          <a
                            href={grp.folderUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Klik untuk terus membuka folder Sub-Standard ini di Google Drive Sekolah"
                            className="text-[10px] font-mono text-emerald-300 hover:text-emerald-200 underline decoration-emerald-500/60 hidden sm:inline-flex items-center gap-1 bg-emerald-950/60 border border-emerald-700/50 px-2 py-0.5 rounded-md transition"
                          >
                            <span>📁 {grp.drivePath}</span>
                            <span className="font-black">↗</span>
                          </a>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                            📁 {grp.drivePath}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black">
                          {grp.docs.length} Evidens
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {grp.docs.map(({ doc: d, isRujukan }, i) => {
                        const driveUrl =
                          d.fileUrl || d.driveFileUrl || d.folderUrl || d.driveFolderUrl;
                        const docFolderPath =
                          d.folderPath || d.driveFolderPath || grp.drivePath;
                        return (
                          <div
                            key={`${d.id}_${i}`}
                            className={`px-3 py-1.5 rounded-xl border shrink-0 transition flex items-center gap-2.5 ${
                              oprDocId === d.id
                                ? 'bg-teal-950 border-teal-500 text-white'
                                : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleLoadSavedOPR(d)}
                              className="text-left cursor-pointer"
                            >
                              <div className="text-[11px] font-bold truncate max-w-[230px] flex items-center gap-1.5">
                                {isRujukan && (
                                  <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[8.5px] font-black shrink-0">
                                    [RUJUKAN]
                                  </span>
                                )}
                                <span className="truncate">{d.programTitle}</span>
                              </div>
                              <div className="text-[9.5px] text-teal-400 font-mono">
                                {d.tarikh} &bull; {grp.subStandardCode}
                                {Array.isArray(d.standards) && d.standards.length > 1
                                  ? ` (${d.standards.map((s) => s.subStandardCode).join(' + ')})`
                                  : ''}
                              </div>
                              {docFolderPath && (
                                <div
                                  className="text-[8.5px] text-slate-400 font-mono truncate max-w-[230px]"
                                  title={docFolderPath}
                                >
                                  📁 {docFolderPath}
                                </div>
                              )}
                            </button>
                            {driveUrl && (
                              <a
                                href={driveUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Buka di Google Drive (${docFolderPath})`}
                                className="px-2 py-1 rounded-lg bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/40 text-[9.5px] font-black shrink-0"
                              >
                                📂 Drive
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-slate-400 bg-slate-950/60 border border-slate-800/80 rounded-xl px-3 py-2">
                Tiada rekod OPR bagi kategori <strong className="text-teal-300">{skpmRadarFilter}</strong> pada sesi ini. Sila pilih Standard Utama &amp; Sub-Standard di bawah untuk menjana dan menyimpan OPR baharu.
              </div>
            )}
          </div>

          {/* Main 2-Column Layout: Left Editor + Right Live A4 Portrait Preview */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* LEFT EDITOR: EDITOR OPR PINTAR SKPM */}
            <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-2">
                  <FileText className="w-4 h-4" />
                  <span>EDITOR OPR PINTAR SKPM</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setOprDocId('');
                    setOprPhotos(['', '', '']);
                    setOprSokonganStandards([]);
                  }}
                  className="text-[11px] font-bold text-teal-300 hover:text-teal-200 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>OPR Baharu</span>
                </button>
              </div>

              <div className="space-y-3">
                {/* 2-LEVEL CASCADING SKAS STANDARD & SUB-STANDARD DROPDOWNS (SKAS v3.0 — UP TO 3 STANDARDS) + EVIDENS REFERENCE BAR */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-indigo-500/40 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-amber-400" />
                      <span>PEMETAAN STANDARD SKAS v3.0 (MAKSIMUM 3 STANDARD GOOGLE DRIVE)</span>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[9.5px] font-black font-mono">
                      {activeOprStandardsPayload.map((s) => s.subStandardCode).join(' + ')}
                    </span>
                  </div>

                  {/* Primary Standard (Standard 1 — Utama) */}
                  <div className="grid grid-cols-1 gap-2 p-2.5 rounded-xl bg-slate-900/70 border border-teal-500/30">
                    <div className="text-[10px] font-black uppercase text-teal-300 flex items-center justify-between">
                      <span>1. Standard Utama (Folder Penuh PDF + Foto di Google Drive)</span>
                      <span className="font-mono text-[9.5px] text-amber-300">UTAMA</span>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                        Standard Utama (Std 1 – Std 5)
                      </label>
                      <select
                        value={oprStandardGroup}
                        onChange={(e) => {
                          const nextGrp = e.target.value as SkasStandardGroupKey;
                          setOprStandardGroup(nextGrp);
                          const grpObj = getSkasGroup(nextGrp);
                          setOprSubStandardCode(grpObj.defaultSubStandardCode);
                        }}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
                      >
                        {SKAS_STANDARDS_DICTIONARY.map((g) => (
                          <option key={g.standardGroup} value={g.standardGroup}>
                            {g.dropdownGroupLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                        Sub-Standard / TUMS Utama
                      </label>
                      <select
                        value={activeOprSkas.subStandardCode}
                        onChange={(e) => setOprSubStandardCode(e.target.value)}
                        className="w-full bg-slate-950 border border-teal-500/50 rounded-xl px-3 py-2 text-xs font-bold text-teal-200"
                      >
                        {getSkasGroup(oprStandardGroup).subStandards.map((sub) => (
                          <option key={sub.code} value={sub.code}>
                            {sub.dropdownLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Optional Secondary Standards (Standard 2 & Standard 3 — Sokongan / Rujukan Shortcut) */}
                  <div className="space-y-2">
                    {oprSokonganStandards.map((sok, idx) => {
                      const resolvedSok = resolveSkasSelection(
                        sok.standardGroup,
                        sok.subStandardCode,
                        selectedPortfolio?.pillar
                      );
                      return (
                        <div
                          key={idx}
                          className="p-2.5 rounded-xl bg-slate-900/60 border border-amber-500/30 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase text-amber-300">
                              {idx + 2}. Standard Sokongan #{idx + 1} (Auto-Shortcut [RUJUKAN] di Google Drive)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setOprSokonganStandards((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-[10px] font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Padam</span>
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-1.5">
                            <select
                              value={resolvedSok.standardGroup}
                              onChange={(e) => {
                                const nextGrp = e.target.value as SkasStandardGroupKey;
                                const grpObj = getSkasGroup(nextGrp);
                                setOprSokonganStandards((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          standardGroup: nextGrp,
                                          subStandardCode: grpObj.defaultSubStandardCode,
                                        }
                                      : item
                                  )
                                );
                              }}
                              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-white"
                            >
                              {SKAS_STANDARDS_DICTIONARY.map((g) => (
                                <option key={g.standardGroup} value={g.standardGroup}>
                                  {g.dropdownGroupLabel}
                                </option>
                              ))}
                            </select>
                            <select
                              value={resolvedSok.subStandardCode}
                              onChange={(e) => {
                                const nextCode = e.target.value;
                                setOprSokonganStandards((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, subStandardCode: nextCode } : item
                                  )
                                );
                              }}
                              className="w-full bg-slate-950 border border-amber-500/40 rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-amber-200"
                            >
                              {getSkasGroup(resolvedSok.standardGroup).subStandards.map((sub) => (
                                <option key={sub.code} value={sub.code}>
                                  {sub.dropdownLabel}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      );
                    })}

                    {oprSokonganStandards.length < 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          const defaultNextGroup: SkasStandardGroupKey =
                            oprStandardGroup === 'Std 5' ? 'Std 2' : 'Std 5';
                          const grpObj = getSkasGroup(defaultNextGroup);
                          setOprSokonganStandards((prev) => [
                            ...prev,
                            {
                              standardGroup: defaultNextGroup,
                              subStandardCode: grpObj.defaultSubStandardCode,
                            },
                          ]);
                        }}
                        className="w-full py-1.5 px-3 rounded-xl border border-dashed border-amber-500/40 hover:border-amber-400 bg-amber-500/5 hover:bg-amber-500/10 text-amber-300 text-[10.5px] font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                          Tambah Standard Sokongan ({oprSokonganStandards.length + 1}/2) — Jana Shortcut [RUJUKAN] Drive
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Light Evidens Reference Bar */}
                  <div className="p-2.5 rounded-xl bg-indigo-950/40 border border-indigo-500/30 space-y-1">
                    <div className="text-[10px] font-black uppercase text-amber-300 flex items-center justify-between">
                      <span>💡 Senarai Semak Cadangan Evidens ({activeOprSkas.subStandardCode}):</span>
                      <span className="text-[9px] font-mono text-indigo-300 truncate max-w-[200px]">
                        📁 {activeOprSkas.driveTargetFolderPath.join(' / ')}
                      </span>
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[10.5px] text-slate-300">
                      {activeOprSkas.suggestedEvidens.map((ev, idx) => (
                        <li key={idx}>{ev}</li>
                      ))}
                    </ul>
                    {activeOprSokonganList.length > 0 && (
                      <div className="pt-1 mt-1 border-t border-indigo-500/30 text-[9.5px] text-amber-200 font-mono">
                        🔗 Shortcut [RUJUKAN] Drive:{' '}
                        {activeOprSokonganList
                          .map((s) => `${s.subStandardCode} (${s.standardFolderName})`)
                          .join(' | ')}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    TAJUK PROGRAM / AKTIVITI (HURUF BESAR PADA POSTER)
                  </label>
                  <input
                    type="text"
                    value={oprTitle}
                    onChange={(e) => setOprTitle(e.target.value.toUpperCase())}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-black text-white uppercase"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Tarikh
                    </label>
                    <input
                      type="date"
                      value={oprTarikh}
                      onChange={(e) => setOprTarikh(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Masa
                    </label>
                    <input
                      type="text"
                      value={oprMasa}
                      onChange={(e) => setOprMasa(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Tempat
                    </label>
                    <input
                      type="text"
                      value={oprTempat}
                      onChange={(e) => setOprTempat(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Sasaran
                    </label>
                    <input
                      type="text"
                      value={oprSasaran}
                      onChange={(e) => setOprSasaran(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                {/* Catatan Ringkas (中文 / BM Kata Kunci) + Auto -> BM Rasmi Skor 4 SKPM */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-teal-500/40 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-black uppercase text-teal-300">
                      CATATAN RINGKAS (中文 / BM KATA KUNCI)
                    </label>
                    <button
                      type="button"
                      onClick={handleAutoFormalizeOPR}
                      className="px-3 py-1 rounded-lg bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-400 hover:to-emerald-400 text-slate-950 text-[10px] font-black uppercase flex items-center gap-1 shadow cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Auto → Templat BM Skor 4 SKPM</span>
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={oprRawNotes}
                    onChange={(e) => {
                      setOprRawNotes(e.target.value);
                      if (oprDraftNotice) setOprDraftNotice('');
                    }}
                    placeholder="Taip kata kunci draf dalam Bahasa Cina atau BM (cth: 全体老师会议, penyelarasan PBD, 顺利完成)..."
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-xs text-white"
                  />
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                    <span>
                      Mod templat tempatan (tanpa caj API): menggunakan Standard, Sub-Standard, Standard Sokongan &amp; kata kunci anda.
                    </span>
                    {oprDraftNotice && (
                      <span className="text-emerald-300 font-bold shrink-0">
                        {activeOprSkas.standardGroup} • {activeOprSkas.subStandardCode} dijana ✓
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    1. OBJEKTIF (1 BARIS = 1 BUTIRAN)
                  </label>
                  <textarea
                    rows={2}
                    value={oprObjektifText}
                    onChange={(e) => setOprObjektifText(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    2. PENGISIAN AKTIVITI
                  </label>
                  <textarea
                    rows={3}
                    value={oprPengisianText}
                    onChange={(e) => setOprPengisianText(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    3. IMPAK &amp; PENCAPAIAN SKPM
                  </label>
                  <textarea
                    rows={2}
                    value={oprImpakText}
                    onChange={(e) => setOprImpakText(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    4. REFLEKSI &amp; TINDAKAN SUSULAN
                  </label>
                  <textarea
                    rows={2}
                    value={oprRefleksiText}
                    onChange={(e) => setOprRefleksiText(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white"
                  />
                </div>

                {/* 3 Circular Photo Uploaders */}
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1.5">
                    MUAT NAIK 3 FOTO BULAT DOKUMENTASI OPR
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {[0, 1, 2].map((slot) => (
                      <div
                        key={slot}
                        className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5 flex flex-col items-center gap-2"
                      >
                        <div className="w-16 h-16 rounded-full border-2 border-teal-500 overflow-hidden bg-slate-900 flex items-center justify-center">
                          {oprPhotos[slot] ? (
                            <img
                              src={oprPhotos[slot]}
                              alt={`Foto ${slot + 1}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-600" />
                          )}
                        </div>
                        <label className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-teal-300 cursor-pointer">
                          <span>Foto {slot + 1}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handlePhotoUpload(slot, e.target.files?.[0])}
                          />
                        </label>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Disediakan Oleh
                    </label>
                    <input
                      type="text"
                      value={oprPreparedBy}
                      onChange={(e) => setOprPreparedBy(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Jawatan Penyedia
                    </label>
                    <input
                      type="text"
                      value={oprPreparedTitle}
                      onChange={(e) => setOprPreparedTitle(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSaveOPR}
                  className="w-full py-3 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-black uppercase tracking-wider shadow-lg cursor-pointer transition"
                >
                  SIMPAN OPR KE ARKIB SEKOLAH
                </button>
              </div>
            </div>

            {/* RIGHT LIVE A4 PORTRAIT PREVIEW */}
            <div className="xl:col-span-7 space-y-3">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black uppercase tracking-wide text-white">
                  Pratonton Poster A4 Potret (SKPM Kualiti@Sekolah)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const currentOprDoc = allDocs.find((x) => x.id === oprDocId);
                    const driveLink = currentOprDoc?.driveFileUrl || currentOprDoc?.driveFolderUrl;
                    return (
                      <>
                        {driveLink && (
                          <a
                            href={driveLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 rounded-xl bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/60 text-xs font-black flex items-center gap-1.5 transition"
                          >
                            <span>📂 Buka di Google Drive Sekolah</span>
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={syncingDriveDocId !== null}
                          onClick={async () => {
                            await handleSaveOPR();
                          }}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/50 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <span>
                            {syncingDriveDocId
                              ? '⏳ Menyegerak Drive...'
                              : '☁️ Hantar ke Drive Sekolah'}
                          </span>
                        </button>
                      </>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      const res = downloadStandalonePrintHtml({
                        elementId: 'ai-setiausaha-opr-poster',
                        title: oprTitle || 'Poster_OPR_SKPM',
                        orientation: 'portrait',
                        singlePage: true,
                      });
                      setBannerMsg({ type: 'info', text: res.message });
                    }}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-700/50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Muat Turun (.html)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = triggerSmartPrint({
                        elementId: 'ai-setiausaha-opr-poster',
                        title: oprTitle || 'Poster_OPR_SKPM',
                        orientation: 'portrait',
                        singlePage: true,
                        onNotice: (msg) => setBannerMsg({ type: 'info', text: msg }),
                      });
                      if (res.mode !== 'native') {
                        setBannerMsg({ type: 'info', text: res.message });
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase flex items-center gap-1.5 shadow cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>CETAK / EKSPORT PDF (1 MUKA SURAT A4)</span>
                  </button>
                </div>
              </div>

              {/* EXACT SKPM KUALITI@SEKOLAH 1-PAGE A4 POSTER */}
              <div
                id="ai-setiausaha-opr-poster"
                className="bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-200 max-w-[794px] print:w-[198mm] print:h-[285mm] print:max-h-[285mm] print:overflow-hidden mx-auto flex flex-col justify-between"
              >
                {/* 1. Dark-Teal Top Banner */}
                <div className="bg-[#0D3B42] text-white px-5 py-3 border-b-4 border-[#D4AF37]">
                  <div className="flex items-center justify-between gap-4 border-b border-teal-700/70 pb-1.5 mb-1.5">
                    <span className="text-[11px] font-black uppercase tracking-widest text-[#FDE047]">
                      SKPM KUALITI@SEKOLAH {selectedAcademicYear} &bull; {activeOprSkas.standardGroup}
                      {activeOprSokonganList.length > 0
                        ? ` + ${activeOprSokonganList.map((s) => s.standardGroup).join(' + ')}`
                        : ''}
                    </span>
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-teal-100">
                      <span>{selectedPortfolio.kodMySG}</span>
                      <span className="px-2 py-0.5 rounded bg-teal-900/90 text-[#FDE047] border border-[#D4AF37]/60">
                        SUB-STANDARD {activeOprStandardsPayload.map((s) => s.subStandardCode).join(' + ')}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-black uppercase tracking-wide text-white leading-tight">
                      {activeOprSkas.standardFullTitle}
                    </div>
                    <div className="text-[10px] font-extrabold uppercase tracking-wide text-teal-100 leading-tight">
                      ASPEK / TUMS {activeOprSkas.subStandardCode}: {activeOprSkas.subStandardTitle.toUpperCase()}
                      {activeOprSokonganList.length > 0 && (
                        <span className="text-amber-300">
                          {' '}
                          &bull; SOKONGAN:{' '}
                          {activeOprSokonganList
                            .map((s) => `${s.subStandardCode} (${s.standardGroup})`)
                            .join(', ')}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] italic text-[#FDE047] leading-snug pt-0.5">
                      Standard Kualiti: &ldquo;{activeOprSkas.kualitiStatement}&rdquo;
                    </p>
                  </div>
                </div>

                {/* 2. Centered School Crest + ONE PAGE REPORT + Activity Title Box */}
                <div className="px-5 pt-3 pb-2.5 border-b-2 border-slate-200 bg-slate-50/70 text-center space-y-1.5">
                  <div className="flex flex-col items-center justify-center gap-1">
                    <SchoolLogo
                      src={effectiveSchoolLogo}
                      schoolCode={effectiveSchoolCode}
                      className="w-14 h-14 bg-white border-slate-300 shadow-sm"
                    />
                    <div className="text-xs font-black uppercase tracking-wide text-[#0D3B42]">
                      {effectiveSchoolName} ({effectiveSchoolCode})
                    </div>
                    <div className="text-2xl font-black tracking-tight text-[#0D3B42] leading-none">
                      ONE PAGE REPORT
                    </div>
                    <div className="text-[9.5px] font-extrabold uppercase tracking-widest text-[#B48A18]">
                      EVIDENS PENGURUSAN BERKUALITI &bull; {selectedPortfolio.jawatankuasaInduk.toUpperCase()}
                    </div>
                  </div>

                  <div className="mt-1.5 py-1.5 px-4 rounded-xl bg-[#0D3B42]/5 border border-[#0D3B42]/20">
                    <h2 className="text-xs font-black uppercase tracking-wide text-[#0D3B42]">
                      {oprTitle || selectedPortfolio.jawatankuasaInduk}
                    </h2>
                  </div>
                </div>

                {/* 3. Two-Column Body: 3 Circular Stacked Photos on Left + 4 Rubric Sections on Right */}
                <div className="p-4 grid grid-cols-12 gap-4 flex-1 items-start">
                  <div className="col-span-4 flex flex-col items-center justify-start pt-0.5">
                    {[0, 1, 2].map((idx) => {
                      const src = oprPhotos[idx];
                      return (
                        <div
                          key={idx}
                          className={`w-36 h-36 rounded-full border-4 border-[#0D3B42] ring-2 ring-[#D4AF37] overflow-hidden bg-slate-100 flex items-center justify-center shadow-lg ${
                            idx > 0 ? '-mt-3' : ''
                          }`}
                        >
                          {src ? (
                            <img
                              src={src}
                              alt={`Dokumentasi ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="text-center px-3 text-slate-400">
                              <ImageIcon className="w-5 h-5 mx-auto mb-1 opacity-40" />
                              <span className="text-[10px] font-bold block">
                                Foto Bulat {idx + 1}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="col-span-8 space-y-2 text-[10.5px] leading-snug">
                    <div>
                      <h4 className="text-[11px] font-black uppercase text-[#0D3B42] border-b border-[#D4AF37] pb-0.5 mb-0.5">
                        1. Objektif:
                      </h4>
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-800 font-medium">
                        {oprObjektifText
                          .split('\n')
                          .map((x) => x.trim())
                          .filter(Boolean)
                          .map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                      </ul>
                    </div>

                    <div>
                      <h4 className="text-[11px] font-black uppercase text-[#0D3B42] border-b border-[#D4AF37] pb-0.5 mb-0.5">
                        2. Pengisian Aktiviti:
                      </h4>
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-800 font-medium">
                        {oprPengisianText
                          .split('\n')
                          .map((x) => x.trim())
                          .filter(Boolean)
                          .map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                      </ul>
                    </div>

                    <div>
                      <h4 className="text-[11px] font-black uppercase text-[#0D3B42] border-b border-[#D4AF37] pb-0.5 mb-0.5">
                        3. Impak &amp; Kemenjadian:
                      </h4>
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-800 font-medium">
                        {oprImpakText
                          .split('\n')
                          .map((x) => x.trim())
                          .filter(Boolean)
                          .map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                      </ul>
                    </div>

                    <div>
                      <h4 className="text-[11px] font-black uppercase text-[#0D3B42] border-b border-[#D4AF37] pb-0.5 mb-0.5">
                        4. Refleksi &amp; Tindakan Susulan:
                      </h4>
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-800 font-medium">
                        {oprRefleksiText
                          .split('\n')
                          .map((x) => x.trim())
                          .filter(Boolean)
                          .map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                      </ul>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 text-[9.5px] grid grid-cols-2 gap-1.5">
                      <div className="col-span-2 border-b border-slate-200 pb-1">
                        <strong>Standard SKAS (Utama):</strong> {activeOprSkas.standardGroup} &bull;{' '}
                        <strong>{activeOprSkas.subStandardCode}</strong> &mdash;{' '}
                        {activeOprSkas.subStandardTitle}
                      </div>
                      {activeOprSokonganList.length > 0 && (
                        <div className="col-span-2 border-b border-slate-200 pb-1 text-teal-800">
                          <strong>Standard Sokongan (Rujukan Silang):</strong>{' '}
                          {activeOprSokonganList
                            .map((s) => `${s.standardGroup} (${s.subStandardCode} — ${s.subStandardTitle})`)
                            .join(' • ')}
                        </div>
                      )}
                      <div>
                        <strong>Tarikh:</strong> {oprTarikh}
                      </div>
                      <div>
                        <strong>Masa:</strong> {oprMasa}
                      </div>
                      <div>
                        <strong>Tempat:</strong> {oprTempat}
                      </div>
                      <div>
                        <strong>Sasaran:</strong> {oprSasaran}
                      </div>
                    </div>

                    <div className="pt-0.5 flex justify-end">
                      <div className="inline-block px-3.5 py-1 rounded-full bg-[#0D3B42] text-white text-[9.5px] font-bold border border-[#D4AF37]">
                        Disediakan oleh:{' '}
                        <span className="font-black text-[#FDE047]">
                          {(oprPreparedBy || currentUser?.name || 'SETIAUSAHA').toUpperCase()}
                        </span>{' '}
                        ({oprPreparedTitle || selectedPortfolio.jawatanRasmi})
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          4. TAB 2 — 2. MEMO MESYUARAT (AUTO-ARRANGED KPM OFFICIAL CALL NOTICE)
         ==================================================================== */}
      {activeTab === 'MEMO' && selectedPortfolio && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT EDITOR: PEMBINA MEMO PANGGILAN MESYUARAT */}
          <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-indigo-300 flex items-center gap-2">
                <Mail className="w-4 h-4" />
                <span>PEMBINA MEMO PANGGILAN MESYUARAT</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setMemoDocId('');
                  setMemoRujKami('');
                }}
                className="text-[11px] font-bold text-indigo-300 hover:text-indigo-200 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Memo Baharu</span>
              </button>
            </div>

            {memoDocs.length > 0 && (
              <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-black uppercase text-indigo-300">
                  Buka Memo ({selectedPillar}):
                </span>
                <select
                  value={memoDocId}
                  onChange={(e) => {
                    const chosen = memoDocs.find((m) => m.id === e.target.value);
                    if (chosen) handleLoadSavedMemo(chosen);
                  }}
                  className="flex-1 min-w-[200px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-bold outline-none cursor-pointer"
                >
                  <option value="">
                    -- Pilih Memo / Mesyuarat {selectedPillar} ({memoDocs.length}) --
                  </option>
                  {memoDocs.map((m, idx) => {
                    const isMakluman =
                      String(m.id || '').startsWith('MAKLUMAN_MEMO_') ||
                      String(m.id || '').startsWith('makluman_ref_');
                    const yrs =
                      Array.isArray(m.academicYears) && m.academicYears.length > 0
                        ? m.academicYears.join(' & ')
                        : m.academicYear || selectedAcademicYear;
                    return (
                      <option key={`${m.id}_${idx}`} value={m.id}>
                        {isMakluman ? '[Makluman] ' : ''}[{m.tarikh} • Sesi {yrs}] {m.programTitle}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  TAJUK RASMI MESYUARAT
                </label>
                <input
                  type="text"
                  value={memoTitle}
                  onChange={(e) => setMemoTitle(e.target.value.toUpperCase())}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-black text-white uppercase"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-black uppercase text-amber-300 mb-1">
                    Rujukan Kami (Isi Manual)
                  </label>
                  <input
                    type="text"
                    value={memoRujKami}
                    onChange={(e) => setMemoRujKami(e.target.value)}
                    placeholder="Sila isi No. Rujukan Kami (cth: YCC3404/600-1/1/01)"
                    className="w-full bg-slate-950 border border-amber-500/40 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Bilangan
                  </label>
                  <input
                    type="text"
                    value={memoBilangan}
                    onChange={(e) => setMemoBilangan(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Tarikh Surat
                  </label>
                  <input
                    type="date"
                    value={memoTarikhSurat}
                    onChange={(e) => setMemoTarikhSurat(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Tarikh Mesyuarat
                  </label>
                  <input
                    type="date"
                    value={memoTarikhMesyuarat}
                    onChange={(e) => setMemoTarikhMesyuarat(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Masa
                  </label>
                  <input
                    type="text"
                    value={memoMasa}
                    onChange={(e) => setMemoMasa(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Tempat
                  </label>
                  <input
                    type="text"
                    value={memoTempat}
                    onChange={(e) => setMemoTempat(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Pengerusi
                  </label>
                  <input
                    type="text"
                    value={memoPengerusi}
                    onChange={(e) => setMemoPengerusi(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    Jawatan Pengerusi
                  </label>
                  <input
                    type="text"
                    value={memoJawatanPengerusi}
                    onChange={(e) => setMemoJawatanPengerusi(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-amber-300 mb-1">
                    Nama Setiausaha (Penyedia Memo)
                  </label>
                  <input
                    type="text"
                    list="memo-setiausaha-teacher-list"
                    value={memoSetiausaha}
                    onChange={(e) => setMemoSetiausaha(e.target.value.toUpperCase())}
                    placeholder="Taip atau pilih nama Setiausaha"
                    className="w-full bg-slate-950 border border-amber-500/40 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white font-bold uppercase"
                  />
                  <datalist id="memo-setiausaha-teacher-list">
                    {teacherRoster.map((t, i) => (
                      <option key={`${t.id}_${i}`} value={t.name}>
                        {t.role}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-amber-300 mb-1">
                    Jawatan Setiausaha
                  </label>
                  <input
                    type="text"
                    value={memoJawatanSetiausaha}
                    onChange={(e) => setMemoJawatanSetiausaha(e.target.value)}
                    placeholder="cth: Setiausaha Pengurusan & Minit Mesyuarat Guru"
                    className="w-full bg-slate-950 border border-amber-500/40 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              {/* SENARAI PENERIMA (DARIPADA PROFIL GURU) */}
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[10px] font-black uppercase text-indigo-300 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      SENARAI PENERIMA (DARIPADA PROFIL GURU) ({memoSelectedTeachers.length} Dipilih)
                    </span>
                  </label>

                  <div className="inline-flex flex-wrap bg-slate-900 p-1 rounded-xl border border-slate-800 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMemoRecipientMode('ALL_TEACHERS');
                        setMemoSelectedTeachers(
                          teacherRoster.map((t) => ({
                            teacherId: t.id,
                            teacherName: t.name,
                            committeeRole: t.role,
                          }))
                        );
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                        memoRecipientMode === 'ALL_TEACHERS' &&
                        memoSelectedTeachers.length === teacherRoster.length
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Semua Guru ({teacherRoster.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMemoRecipientMode('COMMITTEE_ONLY');
                        setMemoSelectedTeachers(currentCommitteeMembers);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                        memoRecipientMode === 'COMMITTEE_ONLY' &&
                        memoSelectedTeachers.length > 0
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Ahli Jawatankuasa ({currentCommitteeMembers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMemoRecipientMode('NONE');
                        setMemoSelectedTeachers([]);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                        memoSelectedTeachers.length === 0
                          ? 'bg-rose-600 text-white'
                          : 'text-rose-400 hover:bg-rose-950/60 hover:text-rose-200'
                      }`}
                      title="Nyahpilih semua penerima (Untick All)"
                    >
                      Nyahpilih Semua (Untick)
                    </button>
                  </div>
                </div>

                <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                  {teacherRoster.map((t, idx) => {
                    const isChecked = memoSelectedTeachers.some(
                      (sel) => sel.teacherName.toUpperCase() === t.name.toUpperCase()
                    );
                    const jkRole = currentCommitteeMembers.find(
                      (m) => m.teacherName.toUpperCase() === t.name.toUpperCase()
                    );
                    return (
                      <div
                        key={`${t.id}_${idx}`}
                        onClick={() => handleToggleMemoTeacher(t)}
                        className={`px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer text-xs ${
                          isChecked
                            ? 'bg-indigo-950/60 border-indigo-600/60 text-white'
                            : 'bg-slate-900/60 border-slate-800/80 text-slate-400 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isChecked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          )}
                          <span className="font-bold truncate">{t.name}</span>
                        </div>
                        {jkRole && (
                          <span className="px-2 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-700/60 text-[9px] font-black shrink-0">
                            {jkRole.committeeRole.startsWith('Penyelaras') ? 'Penyelaras' : 'AJK'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 4. FOKUS / PERBINCANGAN UTAMA + CADANG AGENDA PINTAR */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[10px] font-black uppercase text-slate-300">
                    4. FOKUS / PERBINCANGAN UTAMA (1 BARIS = 1 SUB-AGENDA)
                  </label>
                  <button
                    type="button"
                    onClick={handleCadangAgendaPintar}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>CADANG AGENDA PINTAR</span>
                  </button>
                </div>

                <input
                  type="text"
                  value={memoAiHint}
                  onChange={(e) => setMemoAiHint(e.target.value)}
                  placeholder="Nota tambahan untuk AI (cth: fokus PBD TP1-TP2, persediaan hari sukan)"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
                />

                <textarea
                  rows={4}
                  value={memoFokusText}
                  onChange={(e) => setMemoFokusText(e.target.value)}
                  placeholder="Masukkan topik fokus perbincangan sahaja (1 baris = 1 topik di bawah 2.4). Agenda wajib 2.1, 2.2, 2.3, 2.5 & 2.6 dijana automatik."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSaveMemo(false)}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-wider cursor-pointer transition"
                >
                  SIMPAN MEMO
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveMemo(true)}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
                >
                  <Send className="w-4 h-4" />
                  <span>HANTAR KE PAPARAN MAKLUMAN &amp; WHATSAPP</span>
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT LIVE A4 OFFICIAL LETTER PREVIEW */}
          <div className="xl:col-span-7 space-y-3">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black uppercase tracking-wide text-white">
                Pratonton Surat / Memo Panggilan Mesyuarat Rasmi KPM (A4)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const currentMemoDoc = allDocs.find((x) => x.id === memoDocId);
                  const driveLink = currentMemoDoc?.driveFileUrl || currentMemoDoc?.driveFolderUrl;
                  return (
                    <>
                      {driveLink && (
                        <a
                          href={driveLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 rounded-xl bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/60 text-xs font-black flex items-center gap-1.5 transition"
                        >
                          <span>📂 Buka di Google Drive Sekolah</span>
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={syncingDriveDocId !== null}
                        onClick={async () => {
                          await handleSaveMemo(false);
                          const activeDoc =
                            allDocs.find((x) => x.id === memoDocId) ||
                            ({
                              id:
                                memoDocId ||
                                scopedDocId(
                                  effectiveSchoolCode,
                                  `memo_${selectedAcademicYear}_${Date.now()}`
                                ),
                              docKind: 'MEMO',
                              schoolCode: effectiveSchoolCode,
                              academicYear: selectedAcademicYear,
                              pillar: selectedPortfolio.pillar,
                              kodMySG: selectedPortfolio.kodMySG,
                              jawatankuasaInduk: selectedPortfolio.jawatankuasaInduk,
                              jawatanRasmi: selectedPortfolio.jawatanRasmi,
                              skpmBucket: selectedPortfolio.skpmBucket,
                              skpmCodeBadge: memoRujKami,
                              programTitle: memoTitle.trim().toUpperCase(),
                              tarikh: memoTarikhMesyuarat,
                              masa: memoMasa,
                              tempat: memoTempat,
                              agendaList: cleanFokusAgendaLines(memoFokusText),
                              preparedByName: (
                                memoSetiausaha.trim() ||
                                selectedPortfolio.assignedTeacherName ||
                                currentUser?.name ||
                                'SETIAUSAHA'
                              ).toUpperCase(),
                              preparedByTitle:
                                memoJawatanSetiausaha.trim() || selectedPortfolio.jawatanRasmi,
                            } as AISetiausahaDocument);
                          await handleSyncSavedDocToDrive(activeDoc, 'ai-setiausaha-memo-sheet');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/50 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <span>
                          {syncingDriveDocId
                            ? '⏳ Menyegerak Drive...'
                            : '☁️ Hantar ke Drive Sekolah'}
                        </span>
                      </button>
                    </>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => {
                    const res = downloadStandalonePrintHtml({
                      elementId: 'ai-setiausaha-memo-sheet',
                      title: memoTitle || 'Memo_Mesyuarat_KPM',
                      orientation: 'portrait',
                    });
                    setBannerMsg({ type: 'info', text: res.message });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-700/50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Muat Turun (.html)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = triggerSmartPrint({
                      elementId: 'ai-setiausaha-memo-sheet',
                      title: memoTitle || 'Memo_Mesyuarat_KPM',
                      orientation: 'portrait',
                      onNotice: (msg) => setBannerMsg({ type: 'info', text: msg }),
                    });
                    if (res.mode !== 'native') {
                      setBannerMsg({ type: 'info', text: res.message });
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>CETAK / EKSPORT PDF (A4)</span>
                </button>
              </div>
            </div>

            {/* A4 OFFICIAL KPM CALL NOTICE SHEET */}
            <div
              id="ai-setiausaha-memo-sheet"
              className="bg-white text-black rounded-2xl p-8 sm:p-10 shadow-2xl border border-slate-200 max-w-[794px] mx-auto space-y-4 text-[13px] leading-relaxed"
            >
              {/* Official Letterhead */}
              <div className="border-b-2 border-black pb-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <SchoolLogo
                    src={effectiveSchoolLogo}
                    schoolCode={effectiveSchoolCode}
                    className="w-16 h-16 bg-white border-slate-300 shrink-0"
                  />
                  <div>
                    <div className="text-base font-black uppercase tracking-wide">
                      {effectiveSchoolName}
                    </div>
                    <div className="text-[11px] font-bold text-slate-700">
                      KOD SEKOLAH: {effectiveSchoolCode} &bull; KEMENTERIAN PENDIDIKAN MALAYSIA
                    </div>
                    <div className="text-[11px] text-slate-600">
                      96350 Balingian, Mukah, Sarawak
                    </div>
                  </div>
                </div>
                <div className="border-2 border-black px-3 py-1.5 text-center shrink-0">
                  <div className="text-[10px] font-black uppercase tracking-wider">
                    MEMO DALAMAN / PANGGILAN
                  </div>
                  <div className="text-[10px] font-bold">{memoBilangan}</div>
                </div>
              </div>

              {/* Ruj. Kami & Tarikh */}
              <div className="flex justify-between text-xs pt-1">
                <div>
                  <strong>Ruj. Kami:</strong> {memoRujKami}
                </div>
                <div>
                  <strong>Tarikh:</strong> {memoTarikhSurat}
                </div>
              </div>

              {/* Kepada */}
              <div className="space-y-1">
                <div className="font-bold">Kepada:</div>
                <div className="pl-3 border-l-2 border-slate-400 text-xs space-y-0.5">
                  <div className="font-bold uppercase">
                    Ahli {selectedPortfolio.jawatankuasaInduk} ({memoSelectedTeachers.length} Orang):
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 pt-1">
                    {memoSelectedTeachers.map((t, i) => (
                      <div key={`${t.teacherId}_${i}`}>
                        {i + 1}. {t.teacherName}{' '}
                        <span className="text-[10px] text-slate-600">
                          ({t.committeeRole.startsWith('Penyelaras') ? 'Penyelaras' : 'AJK'})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div>Tuan / Puan,</div>

              {/* Bold Underlined Subject Title */}
              <div className="font-black underline uppercase text-sm">
                {memoTitle}
              </div>

              <p>
                1. Dengan segala hormatnya perkara di atas adalah dirujuk. Sukacita dimaklumkan bahawa{' '}
                <strong>{selectedPortfolio.jawatankuasaInduk}</strong> akan mengadakan mesyuarat seperti ketetapan berikut:
              </p>

              {/* Aligned Metadata Block */}
              <div className="pl-6 space-y-1 text-xs font-semibold">
                <div className="grid grid-cols-12">
                  <span className="col-span-3 font-bold">Tarikh</span>
                  <span className="col-span-9">: {memoTarikhMesyuarat}</span>
                </div>
                <div className="grid grid-cols-12">
                  <span className="col-span-3 font-bold">Masa</span>
                  <span className="col-span-9">: {memoMasa}</span>
                </div>
                <div className="grid grid-cols-12">
                  <span className="col-span-3 font-bold">Tempat</span>
                  <span className="col-span-9">: {memoTempat}</span>
                </div>
                <div className="grid grid-cols-12">
                  <span className="col-span-3 font-bold">Pengerusi</span>
                  <span className="col-span-9">
                    : {memoPengerusi} ({memoJawatanPengerusi})
                  </span>
                </div>
              </div>

              {/* Auto-numbered Agenda (2.1 - 2.6) */}
              <div className="space-y-1">
                <p>2. Agenda mesyuarat adalah seperti berikut:</p>
                <div className="pl-6 space-y-1 text-xs">
                  <div>2.1 Perutusan Pengerusi</div>
                  <div>2.2 Pengesahan Minit Mesyuarat Yang Lalu</div>
                  <div>2.3 Perkara-perkara Berbangkit</div>
                  <div>
                    <div>2.4 Fokus / Perbincangan Utama Mesyuarat:</div>
                    <div className="pl-5 space-y-0.5 mt-0.5">
                      {cleanFokusAgendaLines(memoFokusText).map((item, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <span>&bull;</span>
                          <span>{item}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>2.5 Hal-hal Lain</div>
                  <div>2.6 Penutup</div>
                </div>
              </div>

              <p>
                3. Kehadiran dan kerjasama tuan/puan amatlah dihargai dan didahului dengan ucapan ribuan terima kasih.
              </p>

              <div>Sekian, terima kasih.</div>
              <div className="font-bold text-xs leading-snug">
                &ldquo;MALAYSIA MADANI&rdquo;
                <br />
                &ldquo;BERKHIDMAT UNTUK NEGARA&rdquo;
              </div>

              <div className="pt-4">
                <div>Saya yang menjalankan amanah,</div>
                <div className="mt-10 border-b border-black w-56" />
                <div className="font-black uppercase mt-1 text-xs">
                  (
                  {(
                    memoSetiausaha.trim() ||
                    selectedPortfolio.assignedTeacherName ||
                    currentUser?.name ||
                    'SETIAUSAHA'
                  ).toUpperCase()}
                  )
                </div>
                <div className="text-xs">
                  {memoJawatanSetiausaha.trim() || selectedPortfolio.jawatanRasmi},
                </div>
                <div className="text-xs">{selectedPortfolio.jawatankuasaInduk}</div>
                <div className="text-[11px] text-slate-600 mt-2">
                  s.k. 1. Guru Besar {effectiveSchoolName} &bull; 2. Fail Induk ({selectedPortfolio.kodMySG})
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          5. TAB 3 — 3. MINIT PKPA 2/1991 (OFFICIAL MINUTES + BORANG MAKLUM BALAS)
         ==================================================================== */}
      {activeTab === 'MINIT' && selectedPortfolio && (
        <div className="space-y-4">
          {/* Top Import & View Bar */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] font-black uppercase">
                IMPORT MEMO ({selectedPillar})
              </span>
              <select
                value={minitSourceMemoId}
                onChange={(e) => {
                  const chosen = memoDocs.find((m) => m.id === e.target.value);
                  if (chosen) handleImportMemoIntoMinit(chosen);
                }}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-bold min-w-[250px] max-w-[360px] outline-none cursor-pointer"
              >
                <option value="">
                  -- Pilih Memo / Mesyuarat {selectedPillar} ({memoDocs.length}) --
                </option>
                {memoDocs.map((m, idx) => {
                  const isMakluman =
                    String(m.id || '').startsWith('MAKLUMAN_MEMO_') ||
                    String(m.id || '').startsWith('makluman_ref_');
                  const yrs =
                    Array.isArray(m.academicYears) && m.academicYears.length > 0
                      ? m.academicYears.join(' & ')
                      : m.academicYear || selectedAcademicYear;
                  return (
                    <option key={`${m.id}_${idx}`} value={m.id}>
                      {isMakluman ? '[Makluman] ' : ''}[{m.tarikh} • Sesi {yrs}] {m.programTitle} ({(m.invitedTeachers || []).length} Ahli)
                    </option>
                  );
                })}
              </select>

              <span className="px-2.5 py-1 rounded-lg bg-teal-500/20 border border-teal-500/50 text-teal-300 text-[11px] font-black uppercase">
                BUKA MINIT {selectedPillar} ({minitDocs.length})
              </span>
              <select
                value={minitDocId}
                onChange={(e) => {
                  const chosen = minitDocs.find((m) => m.id === e.target.value);
                  if (chosen) handleLoadSavedMinit(chosen);
                }}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-bold min-w-[240px] max-w-[340px] outline-none cursor-pointer"
              >
                <option value="">
                  -- Pilih Minit {selectedPillar} ({minitDocs.length}) --
                </option>
                {minitDocs.map((m, idx) => {
                  const yrs =
                    Array.isArray(m.academicYears) && m.academicYears.length > 0
                      ? m.academicYears.join(' & ')
                      : m.academicYear || selectedAcademicYear;
                  return (
                    <option key={`${m.id}_${idx}`} value={m.id}>
                      [{m.tarikh} • Sesi {yrs}] {m.programTitle}
                    </option>
                  );
                })}
              </select>

              {/* Session Scope Quick Toggle Pill */}
              <div className="inline-flex bg-slate-950 p-0.5 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setArchiveSessionScope('CURRENT')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                    archiveSessionScope === 'CURRENT'
                      ? 'bg-teal-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Sesi {selectedAcademicYear}
                </button>
                <button
                  type="button"
                  onClick={() => setArchiveSessionScope('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                    archiveSessionScope === 'ALL'
                      ? 'bg-teal-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Semua Sesi
                </button>
              </div>
            </div>

            {/* View Switcher Pills */}
            <div className="inline-flex bg-slate-950 p-1 rounded-xl border border-slate-800 gap-1">
              {[
                { id: 'BOTH', label: 'Minit + Maklum Balas' },
                { id: 'MINIT_ONLY', label: 'Minit Sahaja' },
                { id: 'MAKLUM_BALAS_ONLY', label: 'Borang Maklum Balas Sahaja' },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setMinitViewMode(v.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black cursor-pointer transition ${
                    minitViewMode === v.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* LEFT EDITOR: EDITOR MINIT MESYUARAT (PKPA BIL. 2/1991) */}
            <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4" />
                  <span>EDITOR MINIT MESYUARAT (PKPA BIL. 2/1991)</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setMinitDocId('');
                    setMinitSourceMemoId('');
                    setMinitRujKami('');
                  }}
                  className="text-[11px] font-bold text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Minit Baharu</span>
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                    TAJUK MINIT MESYUARAT
                  </label>
                  <input
                    type="text"
                    value={minitTitle}
                    onChange={(e) => setMinitTitle(e.target.value.toUpperCase())}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-black text-white uppercase"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-amber-300 mb-1">
                    Rujukan Kami (Isi Manual)
                  </label>
                  <input
                    type="text"
                    value={minitRujKami}
                    onChange={(e) => setMinitRujKami(e.target.value)}
                    placeholder="Sila isi No. Rujukan Kami (cth: YCC3404/600-1/1/01)"
                    className="w-full bg-slate-950 border border-amber-500/40 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Tarikh
                    </label>
                    <input
                      type="date"
                      value={minitTarikh}
                      onChange={(e) => setMinitTarikh(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Masa
                    </label>
                    <input
                      type="text"
                      value={minitMasa}
                      onChange={(e) => setMinitMasa(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Tempat
                    </label>
                    <input
                      type="text"
                      value={minitTempat}
                      onChange={(e) => setMinitTempat(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Pengerusi
                    </label>
                    <input
                      type="text"
                      value={minitPengerusi}
                      onChange={(e) => setMinitPengerusi(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Pencatat (Setiausaha)
                    </label>
                    <input
                      type="text"
                      value={minitPencatat}
                      onChange={(e) => setMinitPencatat(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                      Turut Hadir (jika ada)
                    </label>
                    <input
                      type="text"
                      value={minitTurutHadir}
                      onChange={(e) => setMinitTurutHadir(e.target.value)}
                      placeholder="cth: Pegawai SISC+ PPD..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                {/* KEHADIRAN AHLI (STRICT 1-TO-1 INHERITANCE) */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[10px] font-black uppercase text-teal-300">
                      KEHADIRAN AHLI ({minitAttendance.filter((a) => a.status === 'HADIR').length}/
                      {minitAttendance.length} HADIR)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setMinitAttendance((prev) =>
                          prev.map((a) => ({ ...a, status: 'HADIR', reason: '' }))
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-black cursor-pointer"
                    >
                      Tanda Semua Hadir
                    </button>
                  </div>

                  <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                    {minitAttendance.map((att, idx) => (
                      <div
                        key={`${att.teacherId}_${idx}`}
                        className="p-2 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {idx + 1}. {att.teacherName}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {att.committeeRole}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setMinitAttendance((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, status: 'HADIR' } : x
                                )
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                              att.status === 'HADIR'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            Hadir
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMinitAttendance((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? {
                                        ...x,
                                        status: 'TIDAK_HADIR_BERSEBAB',
                                        reason: x.reason || 'Urusan Rasmi / Cuti',
                                      }
                                    : x
                                )
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                              att.status !== 'HADIR'
                                ? 'bg-amber-600 text-slate-950'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            Bersebab
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* BUTIRAN AGENDA & TINDAKAN (6 ITEM) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[10px] font-black uppercase text-amber-300">
                      BUTIRAN AGENDA &amp; TINDAKAN ({minitAgendaItems.length} ITEM)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleFormalizeAllMinitPKPA}
                        className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-[10px] font-black uppercase flex items-center gap-1 shadow cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>AI RASMI PKPA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setMinitAgendaItems((prev) => {
                            const halLainIdx = prev.findIndex((it) =>
                              /^hal[- ]?hal\s+lain/i.test(String(it.title || '').trim())
                            );
                            const penutupIdx = prev.findIndex((it) =>
                              /^penutup|penangguhan/i.test(String(it.title || '').trim())
                            );
                            const insertIdx =
                              halLainIdx >= 0
                                ? halLainIdx
                                : penutupIdx >= 0
                                ? penutupIdx
                                : prev.length;
                            const nextNum = insertIdx + 1;
                            const newCard: MinitPKPAAgendaItem = {
                              id: `ag-fokus-${Date.now()}`,
                              bil: `${nextNum}.0`,
                              title: `Fokus Perbincangan Tambahan`,
                              rawKeywords: 'Perbincangan & keputusan mesyuarat...',
                              formalText: `${nextNum}.1 Mesyuarat membincangkan perkara ini dan memutuskan agar tindakan susulan dilaksanakan mengikut ketetapan jawatankuasa.`,
                              tindakan: 'Penyelaras & Semua AJK',
                              statusMaklumBalas: 'Pelaksanaan sedang berjalan mengikut jadual.',
                            };
                            const nextList = [
                              ...prev.slice(0, insertIdx),
                              newCard,
                              ...prev.slice(insertIdx),
                            ];
                            return renumberMinitAgendaItems(nextList);
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-black cursor-pointer"
                      >
                        + Tambah
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                    {minitAgendaItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={item.bil}
                            onChange={(e) =>
                              setMinitAgendaItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, bil: e.target.value } : x
                                )
                              )
                            }
                            className="w-14 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-black text-amber-300 text-center"
                          />
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) =>
                              setMinitAgendaItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, title: e.target.value } : x
                                )
                              )
                            }
                            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold text-white"
                          />
                          {idx >= 4 &&
                            !/^(?:hal[- ]?hal\s+lain|penutup|penangguhan)/i.test(
                              item.title.trim()
                            ) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setMinitAgendaItems((prev) =>
                                    renumberMinitAgendaItems(prev.filter((_, i) => i !== idx))
                                  )
                                }
                                title="Padam kad fokus ini & susun semula nombor"
                                className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[9.5px] font-black uppercase text-teal-300">
                            Perbincangan / Catatan Ringkas (中文 / BM)
                          </label>
                          <textarea
                            rows={2}
                            value={item.rawKeywords}
                            onChange={(e) =>
                              setMinitAgendaItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, rawKeywords: e.target.value } : x
                                )
                              )
                            }
                            placeholder="Tuliskan isi perbincangan / keputusan mesyuarat bagi perkara ini (中文 / BM)..."
                            className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] text-teal-200"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[9.5px] font-black uppercase text-slate-400">
                            Teks Minit Rasmi (PKPA Bil. 2/1991)
                          </label>
                          <textarea
                            rows={2}
                            value={item.formalText}
                            onChange={(e) =>
                              setMinitAgendaItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, formalText: e.target.value } : x
                                )
                              )
                            }
                            className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={item.tindakan}
                            onChange={(e) =>
                              setMinitAgendaItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, tindakan: e.target.value } : x
                                )
                              )
                            }
                            placeholder="TINDAKAN (cth: Makluman / Semua Guru)"
                            className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-[11px] text-amber-300 font-bold"
                          />
                          <input
                            type="text"
                            value={item.statusMaklumBalas}
                            onChange={(e) =>
                              setMinitAgendaItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? { ...x, statusMaklumBalas: e.target.value }
                                    : x
                                )
                              )
                            }
                            placeholder="Maklum Balas Pelaksanaan..."
                            className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-[11px] text-slate-300"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSaveMinitPKPA}
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider shadow-lg cursor-pointer transition"
                >
                  SIMPAN MINIT PKPA &amp; MAKLUM BALAS
                </button>
              </div>
            </div>

            {/* RIGHT LIVE A4 OFFICIAL DOCUMENT PREVIEW */}
            <div className="xl:col-span-7 space-y-3">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black uppercase tracking-wide text-white">
                  Pratonton Rasmi PKPA Bil. 2/1991 &amp; Borang Maklum Balas (A4)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const currentMinitDoc = allDocs.find((x) => x.id === minitDocId);
                    const driveLink = currentMinitDoc?.driveFileUrl || currentMinitDoc?.driveFolderUrl;
                    return (
                      <>
                        {driveLink && (
                          <a
                            href={driveLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 rounded-xl bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/60 text-xs font-black flex items-center gap-1.5 transition"
                          >
                            <span>📂 Buka di Google Drive Sekolah</span>
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={syncingDriveDocId !== null}
                          onClick={async () => {
                            await handleSaveMinitPKPA();
                          }}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/50 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <span>
                            {syncingDriveDocId
                              ? '⏳ Menyegerak Drive...'
                              : '☁️ Hantar ke Drive Sekolah'}
                          </span>
                        </button>
                      </>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      const res = downloadStandalonePrintHtml({
                        elementId: 'ai-setiausaha-minit-sheet',
                        title: minitTitle || 'Minit_Mesyuarat_PKPA',
                        orientation: 'portrait',
                      });
                      setBannerMsg({ type: 'info', text: res.message });
                    }}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-700/50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Muat Turun (.html)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = triggerSmartPrint({
                        elementId: 'ai-setiausaha-minit-sheet',
                        title: minitTitle || 'Minit_Mesyuarat_PKPA',
                        orientation: 'portrait',
                        onNotice: (msg) => setBannerMsg({ type: 'info', text: msg }),
                      });
                      if (res.mode !== 'native') {
                        setBannerMsg({ type: 'info', text: res.message });
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase flex items-center gap-1.5 shadow cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>CETAK / EKSPORT PDF (A4)</span>
                  </button>
                </div>
              </div>

              <div
                id="ai-setiausaha-minit-sheet"
                className="bg-white text-black rounded-2xl p-8 sm:p-10 shadow-2xl border border-slate-200 max-w-[794px] mx-auto space-y-6 text-xs leading-relaxed"
              >
                {/* PART A: MINIT MESYUARAT PKPA BIL. 2/1991 */}
                {(minitViewMode === 'BOTH' || minitViewMode === 'MINIT_ONLY') && (
                  <div className="space-y-4">
                    <div className="text-center border-b-2 border-black pb-3 space-y-1">
                      <SchoolLogo
                        src={effectiveSchoolLogo}
                        schoolCode={effectiveSchoolCode}
                        className="w-14 h-14 mx-auto bg-white border-slate-300"
                      />
                      <div className="font-black text-sm uppercase">
                        {effectiveSchoolName} ({effectiveSchoolCode})
                      </div>
                      <div className="font-black text-sm underline uppercase pt-1">
                        {minitTitle}
                      </div>
                    </div>

                    {/* 2-Column Metadata Table */}
                    <table className="w-full border-collapse border border-black text-xs">
                      <tbody>
                        <tr>
                          <td className="border border-black px-3 py-1.5 font-bold w-36 bg-slate-50">
                            Ruj. Kami
                          </td>
                          <td className="border border-black px-3 py-1.5 font-mono">
                            {minitRujKami}
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-black px-3 py-1.5 font-bold w-36 bg-slate-50">
                            Tarikh
                          </td>
                          <td className="border border-black px-3 py-1.5">{minitTarikh}</td>
                        </tr>
                        <tr>
                          <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                            Masa
                          </td>
                          <td className="border border-black px-3 py-1.5">{minitMasa}</td>
                        </tr>
                        <tr>
                          <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                            Tempat
                          </td>
                          <td className="border border-black px-3 py-1.5">{minitTempat}</td>
                        </tr>
                        <tr>
                          <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                            Pengerusi
                          </td>
                          <td className="border border-black px-3 py-1.5 font-bold">
                            {minitPengerusi}
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                            Pencatat
                          </td>
                          <td className="border border-black px-3 py-1.5">{minitPencatat}</td>
                        </tr>
                      </tbody>
                    </table>

                    {/* 2-Column Numbered KEHADIRAN Roster */}
                    <div className="border border-black p-3 space-y-2">
                      <div className="font-black uppercase underline">
                        KEHADIRAN ({minitAttendance.filter((a) => a.status === 'HADIR').length} /{' '}
                        {minitAttendance.length} ORANG):
                      </div>
                      <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                        {minitAttendance
                          .filter((a) => a.status === 'HADIR')
                          .map((a, i) => (
                            <div key={`${a.teacherId}_${i}`}>
                              {i + 1}. <strong>{a.teacherName}</strong> ({a.committeeRole})
                            </div>
                          ))}
                      </div>
                      {minitAttendance.some((a) => a.status !== 'HADIR') && (
                        <div className="pt-2 border-t border-slate-300">
                          <div className="font-bold">Tidak Hadir (Bersebab):</div>
                          <div className="grid grid-cols-2 gap-x-6 gap-y-0.5">
                            {minitAttendance
                              .filter((a) => a.status !== 'HADIR')
                              .map((a, i) => (
                                <div key={`abs_${i}`}>
                                  {i + 1}. {a.teacherName} ({a.reason || 'Bersebab'})
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                      {minitTurutHadir && (
                        <div className="pt-1 border-t border-slate-300">
                          <strong>Turut Hadir:</strong> {minitTurutHadir}
                        </div>
                      )}
                    </div>

                    {/* Formal 3-Column PKPA Table */}
                    <table className="w-full border-collapse border border-black text-xs">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="border border-black px-2 py-2 text-center w-14 font-black">
                            BIL.
                          </th>
                          <th className="border border-black px-3 py-2 text-left font-black">
                            AGENDA / PERKARA &amp; KEPUTUSAN MESYUARAT
                          </th>
                          <th className="border border-black px-2.5 py-2 text-center w-36 font-black">
                            TINDAKAN
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {minitAgendaItems.map((ag) => (
                          <tr key={ag.id}>
                            <td className="border border-black px-2 py-2 text-center font-bold align-top">
                              {ag.bil}
                            </td>
                            <td className="border border-black px-3 py-2 align-top space-y-1">
                              <div className="font-black uppercase underline">{ag.title}</div>
                              <div className="whitespace-pre-line">{ag.formalText}</div>
                            </td>
                            <td className="border border-black px-2.5 py-2 text-center font-bold align-top">
                              {ag.tindakan}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="grid grid-cols-2 gap-8 pt-6">
                      <div>
                        <div>Disediakan oleh,</div>
                        <div className="mt-10 border-b border-black w-48" />
                        <div className="font-black uppercase mt-1">{minitPencatat}</div>
                        <div>Setiausaha Mesyuarat</div>
                      </div>
                      <div>
                        <div>Disahkan oleh,</div>
                        <div className="mt-10 border-b border-black w-48" />
                        <div className="font-black uppercase mt-1">{minitPengerusi}</div>
                        <div>Pengerusi Mesyuarat</div>
                      </div>
                    </div>
                  </div>
                )}

                {/* PART B: BORANG MAKLUM BALAS MINIT MESYUARAT (PKPA BIL. 2/1991) */}
                {(minitViewMode === 'BOTH' || minitViewMode === 'MAKLUM_BALAS_ONLY') && (
                  <div className="pt-6 border-t-2 border-dashed border-slate-400 space-y-3">
                    <div className="text-center">
                      <div className="font-black text-sm uppercase underline">
                        BORANG MAKLUM BALAS MINIT MESYUARAT (PKPA BIL. 2 TAHUN 1991)
                      </div>
                      <div className="text-xs font-bold mt-0.5">{minitTitle}</div>
                    </div>

                    <table className="w-full border-collapse border border-black text-xs">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="border border-black px-2 py-1.5 w-12 text-center">
                            BIL.
                          </th>
                          <th className="border border-black px-2 py-1.5 w-20 text-center">
                            PARA
                          </th>
                          <th className="border border-black px-2.5 py-1.5 text-left">
                            PERKARA / KEPUTUSAN MESYUARAT
                          </th>
                          <th className="border border-black px-2 py-1.5 w-28 text-center">
                            TINDAKAN
                          </th>
                          <th className="border border-black px-2.5 py-1.5 text-left">
                            STATUS PELAKSANAAN / MAKLUM BALAS
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {minitAgendaItems
                          .filter(
                            (x) =>
                              x.tindakan &&
                              String(x.tindakan || '').trim().toLowerCase() !== 'makluman' &&
                              x.statusMaklumBalas !== '-'
                          )
                          .map((x, i) => (
                            <tr key={`mb_${x.id}`}>
                              <td className="border border-black px-2 py-1.5 text-center">
                                {i + 1}
                              </td>
                              <td className="border border-black px-2 py-1.5 text-center font-bold">
                                {x.bil}
                              </td>
                              <td className="border border-black px-2.5 py-1.5">
                                <div className="font-bold">{x.title}</div>
                                <div className="text-[11px]">{x.formalText}</div>
                              </td>
                              <td className="border border-black px-2 py-1.5 text-center font-bold">
                                {x.tindakan}
                              </td>
                              <td className="border border-black px-2.5 py-1.5">
                                {x.statusMaklumBalas}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          6. TAB 4 — 4. SURAT LANTIKAN MYSG (BERSEPADU + KERATAN AKUAN PENERIMAAN)
         ==================================================================== */}
      {activeTab === 'LANTIKAN' && selectedPortfolio && (
        <div className="space-y-4">
          {/* Top Controls Bar */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex bg-slate-950 p-1 rounded-xl border border-slate-800 gap-1">
                <button
                  type="button"
                  onClick={() => setLantikanMode('INDIVIDU_BERSEPADU')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                    lantikanMode === 'INDIVIDU_BERSEPADU'
                      ? 'bg-purple-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Lantikan Bersepadu Guru (Penyelaras + AJK)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLantikanMode('IKUT_PORTFOLIO')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                    lantikanMode === 'IKUT_PORTFOLIO'
                      ? 'bg-purple-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>Lantikan Jawatankuasa Semasa ({selectedPortfolio.kodMySG})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLantikanMode('KUASA_MEROTAN_LAMPIRAN_A');
                    setLantikanRujKami(`${effectiveSchoolCode}/700-HEM/ROTAN/${selectedAcademicYear}(01)`);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                    lantikanMode === 'KUASA_MEROTAN_LAMPIRAN_A'
                      ? 'bg-rose-600 text-white'
                      : 'text-rose-300 hover:text-white'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Surat Penurunan Kuasa Merotan (Lampiran A — SPI Bil. 7/2003)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLantikanMode('PUKAL_SEMUA_GURU')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                    lantikanMode === 'PUKAL_SEMUA_GURU'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-amber-300 hover:text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Semua Guru (Pukal · {appointedTeachersForBatch.length})</span>
                </button>
              </div>

              {(lantikanMode === 'INDIVIDU_BERSEPADU' ||
                lantikanMode === 'KUASA_MEROTAN_LAMPIRAN_A') && (
                <select
                  value={lantikanTeacherKey}
                  onChange={(e) => setLantikanTeacherKey(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-bold outline-none cursor-pointer"
                >
                  {teacherRoster.map((t, idx) => (
                    <option key={`${t.id}_${idx}`} value={t.name}>
                      {t.name} ({t.role})
                    </option>
                  ))}
                </select>
              )}

              <input
                type="date"
                value={lantikanTarikhSurat}
                onChange={(e) => setLantikanTarikhSurat(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />

              <input
                type="text"
                value={lantikanRujKami}
                onChange={(e) => setLantikanRujKami(e.target.value)}
                placeholder="No. Rujukan Surat"
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono w-56"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={lantikanDownloadingWord || appointedTeachersForBatch.length === 0}
                onClick={async () => {
                  setLantikanDownloadingWord(true);
                  try {
                    const res = await downloadAllSuratPelantikanWord({
                      teachers: appointedTeachersForBatch,
                      items: portfolios,
                      schoolCode: effectiveSchoolCode,
                      schoolName: effectiveSchoolName,
                      schoolLogoUrl: effectiveSchoolLogo,
                      academicYear: selectedAcademicYear,
                      tarikhSurat: lantikanTarikhSurat,
                      principalName,
                      includeAcceptanceSlip: true,
                    });
                    setBannerMsg({ type: res.ok ? 'success' : 'error', text: res.message });
                  } finally {
                    setLantikanDownloadingWord(false);
                  }
                }}
                title={`Muat turun semua ${appointedTeachersForBatch.length} surat pelantikan guru dalam satu fail Word (.doc)`}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FileText className="w-4 h-4" />
                <span>
                  {lantikanDownloadingWord
                    ? 'Menjana Word...'
                    : `Muat Turun Semua (.doc · ${appointedTeachersForBatch.length})`}
                </span>
              </button>

              <button
                type="button"
                disabled={lantikanZipping || appointedTeachersForBatch.length === 0}
                onClick={async () => {
                  setLantikanZipping(true);
                  try {
                    const res = await downloadAllSuratPelantikanZip({
                      teachers: appointedTeachersForBatch,
                      items: portfolios,
                      schoolCode: effectiveSchoolCode,
                      schoolName: effectiveSchoolName,
                      schoolLogoUrl: effectiveSchoolLogo,
                      academicYear: selectedAcademicYear,
                      tarikhSurat: lantikanTarikhSurat,
                      principalName,
                      includeAcceptanceSlip: true,
                    });
                    setBannerMsg({ type: res.ok ? 'success' : 'error', text: res.message });
                  } finally {
                    setLantikanZipping(false);
                  }
                }}
                title={`Muat turun ZIP mengandungi surat individu setiap guru (${appointedTeachersForBatch.length} guru)`}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Archive className="w-4 h-4" />
                <span>
                  {lantikanZipping
                    ? 'Menjana ZIP...'
                    : `Muat Turun ZIP (${appointedTeachersForBatch.length} Guru)`}
                </span>
              </button>

              {lantikanMode !== 'PUKAL_SEMUA_GURU' && (
                <button
                  type="button"
                  disabled={syncingDriveDocId !== null}
                  onClick={async () => {
                    const lantikanSkas =
                      lantikanMode === 'IKUT_PORTFOLIO'
                        ? resolveSkasSelection(
                            selectedPortfolio.skpmBucket,
                            selectedPortfolio.skpmCodeDisplay || selectedPortfolio.skpmStandardRef,
                            selectedPortfolio.pillar
                          )
                        : resolveSkasSelection('Std 2', '2.1.1', 'PENGURUSAN_AM');
                    const lantikanDoc: AISetiausahaDocument = {
                      id: scopedDocId(
                        effectiveSchoolCode,
                        `lantikan_${selectedAcademicYear}_${Date.now()}`
                      ),
                      docKind: 'SURAT_LANTIKAN',
                      schoolCode: effectiveSchoolCode,
                      academicYear: selectedAcademicYear,
                      academicYears: [selectedAcademicYear],
                      pillar:
                        lantikanMode === 'IKUT_PORTFOLIO'
                          ? selectedPortfolio.pillar
                          : 'PENGURUSAN_AM',
                      kodMySG:
                        lantikanMode === 'IKUT_PORTFOLIO'
                          ? selectedPortfolio.kodMySG
                          : lantikanSkas.subStandardCode,
                      jawatankuasaInduk:
                        lantikanMode === 'IKUT_PORTFOLIO'
                          ? selectedPortfolio.jawatankuasaInduk
                          : 'Jawatankuasa Pengurusan Sumber Manusia & Watikah Pelantikan MySG',
                      standardGroup: lantikanSkas.standardGroup,
                      subStandardCode: lantikanSkas.subStandardCode,
                      subStandardTitle: lantikanSkas.subStandardTitle,
                      driveTargetFolderPath: lantikanSkas.driveTargetFolderPath,
                      skpmBucket: lantikanSkas.standardGroup,
                      skpmCodeBadge: lantikanRujKami,
                      programTitle:
                        lantikanMode === 'IKUT_PORTFOLIO'
                          ? `SURAT LANTIKAN ${selectedPortfolio.jawatankuasaInduk} (${selectedPortfolio.assignedTeacherName || 'PENYELARAS'})`
                          : `SURAT LANTIKAN BERSEPADU MYSG (${selectedTeacherLantikanSummary.teacherName})`,
                      tarikh: lantikanTarikhSurat,
                    };
                    await handleSyncSavedDocToDrive(lantikanDoc, 'ai-setiausaha-lantikan-sheet');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/50 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {syncingDriveDocId ? '⏳ Menyegerak Drive...' : '☁️ Hantar ke Drive Sekolah'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const isBatch = lantikanMode === 'PUKAL_SEMUA_GURU';
                  const res = downloadStandalonePrintHtml({
                    elementId: isBatch
                      ? 'ai-setiausaha-lantikan-batch-sheet'
                      : 'ai-setiausaha-lantikan-sheet',
                    title: isBatch
                      ? `Semua_Surat_Lantikan_MySG_Sesi_${selectedAcademicYear}`
                      : `Surat_Lantikan_MySG_Sesi_${selectedAcademicYear}`,
                    orientation: 'portrait',
                  });
                  setBannerMsg({ type: 'info', text: res.message });
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-700/50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>
                  {lantikanMode === 'PUKAL_SEMUA_GURU'
                    ? 'Muat Turun Semua (.html)'
                    : 'Muat Turun (.html)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const isBatch = lantikanMode === 'PUKAL_SEMUA_GURU';
                  const res = triggerSmartPrint({
                    elementId: isBatch
                      ? 'ai-setiausaha-lantikan-batch-sheet'
                      : 'ai-setiausaha-lantikan-sheet',
                    title: isBatch
                      ? `Semua_Surat_Lantikan_MySG_Sesi_${selectedAcademicYear}`
                      : `Surat_Lantikan_MySG_Sesi_${selectedAcademicYear}`,
                    orientation: 'portrait',
                    onNotice: (msg) => setBannerMsg({ type: 'info', text: msg }),
                  });
                  if (res.mode !== 'native') {
                    setBannerMsg({ type: 'info', text: res.message });
                  }
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase flex items-center gap-1.5 shadow cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>
                  {lantikanMode === 'PUKAL_SEMUA_GURU'
                    ? `CETAK SEMUA (${appointedTeachersForBatch.length} GURU)`
                    : 'CETAK / EKSPORT PDF (A4)'}
                </span>
              </button>
            </div>
          </div>

          {lantikanMode === 'PUKAL_SEMUA_GURU' ? (
            <div id="ai-setiausaha-lantikan-batch-sheet" className="space-y-8">
              {appointedTeachersForBatch.map((tr, tIdx) => {
                const isLast = tIdx === appointedTeachersForBatch.length - 1;
                const penRoles = tr.positions;
                const ahliRoles = tr.ahliPositions;
                const tId = (tr.teacherId || '').trim();
                const tNameUp = (tr.teacherName || '').trim().toUpperCase();
                const matchesTeacher = (co: { teacherId?: string; teacherName?: string }) =>
                  (tId && co.teacherId === tId) ||
                  (tNameUp && (co.teacherName || '').trim().toUpperCase() === tNameUp);
                const coUnitsByInduk = new Map<string, string[]>();
                portfolios.forEach((it) => {
                  if (!Array.isArray(it.kokoPenasihatBersama) || !it.kokoPenasihatBersama.some(matchesTeacher)) {
                    return;
                  }
                  const indukKey = normalizeJawatankuasaIndukKey(it.jawatankuasaInduk);
                  const unitName = extractKokoUnitNameFromItem(it) || it.jawatanRasmi;
                  const list = coUnitsByInduk.get(indukKey) || [];
                  if (unitName && !list.includes(unitName)) list.push(unitName);
                  coUnitsByInduk.set(indukKey, list);
                });
                const representedIndukKeys = new Set(
                  ahliRoles.map((p) => normalizeJawatankuasaIndukKey(p.jawatankuasaInduk))
                );
                const extraCoOnlyRows = portfolios.filter((it) => {
                  if (!Array.isArray(it.kokoPenasihatBersama) || !it.kokoPenasihatBersama.some(matchesTeacher)) {
                    return false;
                  }
                  return !representedIndukKeys.has(normalizeJawatankuasaIndukKey(it.jawatankuasaInduk));
                });
                return (
                  <div
                    key={`hub_batch_${tr.teacherId}_${tIdx}`}
                    style={{
                      pageBreakAfter: isLast ? 'auto' : 'always',
                      breakAfter: isLast ? 'auto' : 'page',
                    }}
                    className="bg-white text-black rounded-2xl p-8 sm:p-10 shadow-2xl border border-slate-200 max-w-[794px] mx-auto space-y-4 text-xs leading-relaxed"
                  >
                    <div className="border-b-2 border-black pb-3 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <SchoolLogo
                          src={effectiveSchoolLogo || undefined}
                          schoolCode={effectiveSchoolCode}
                          className="w-16 h-16 bg-white border-slate-300 shrink-0"
                        />
                        <div>
                          <div className="text-base font-black uppercase tracking-wide">
                            {effectiveSchoolName}
                          </div>
                          <div className="text-[11px] font-bold text-slate-700">
                            KOD SEKOLAH: {effectiveSchoolCode} &bull; KEMENTERIAN PENDIDIKAN MALAYSIA
                          </div>
                        </div>
                      </div>
                      <div className="border-2 border-black px-3 py-1 text-center shrink-0">
                        <div className="text-[10px] font-black uppercase">WATIKAH PELANTIKAN MYSG</div>
                        <div className="text-[10px] font-bold">SESI {selectedAcademicYear}</div>
                      </div>
                    </div>

                    <div className="flex justify-between pt-1">
                      <div>
                        <strong>Ruj. Kami:</strong> {effectiveSchoolCode}/500-MYSG/{selectedAcademicYear}(
                        {String(tIdx + 1).padStart(2, '0')})
                      </div>
                      <div>
                        <strong>Tarikh:</strong> {lantikanTarikhSurat}
                      </div>
                    </div>

                    <div>
                      <div>Kepada,</div>
                      <div className="font-black uppercase text-sm">{tr.teacherName}</div>
                      <div>Pegawai Perkhidmatan Pendidikan,</div>
                      <div>{effectiveSchoolName}</div>
                    </div>

                    <div>Tuan / Puan,</div>
                    <div className="font-black underline uppercase text-xs">
                      PELANTIKAN RASMI JAWATANKUASA PENGURUSAN SEKOLAH (MYSG &amp; SKPM KUALITI@SEKOLAH) BAGI SESI PERSEKOLAHAN {selectedAcademicYear}
                    </div>
                    <p>Dengan segala hormatnya perkara di atas adalah dirujuk.</p>
                    <p>
                      2. Sukacita dimaklumkan bahawa pihak pengurusan <strong>{effectiveSchoolName}</strong> melantik tuan/puan secara rasmi dalam Jawatankuasa Pengurusan Sekolah bagi <strong>Sesi Persekolahan {selectedAcademicYear}</strong> (Jumlah Beban: <strong>{tr.totalMata} Mata MySG</strong>):
                    </p>

                    <div>
                      <div className="font-black uppercase bg-slate-100 border border-black px-2.5 py-1 text-[11px]">
                        A. LANTIKAN PENYELARAS / SETIAUSAHA / KETUA ({tr.jrMata} MATA)
                      </div>
                      {penRoles.length > 0 ? (
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-50">
                              <th className="border border-black px-2 py-1 w-8 text-center">Bil</th>
                              <th className="border border-black px-2 py-1 text-left w-28">Kod MySG</th>
                              <th className="border border-black px-2 py-1 text-left">Jawatankuasa &amp; Jawatan Rasmi</th>
                              <th className="border border-black px-2 py-1 text-center w-24">Beban</th>
                            </tr>
                          </thead>
                          <tbody>
                            {penRoles.map((r, i) => (
                              <tr key={`${r.kodMySG}_${i}`}>
                                <td className="border border-black px-2 py-1 text-center">{i + 1}</td>
                                <td className="border border-black px-2 py-1 font-mono font-bold">{r.kodMySG}</td>
                                <td className="border border-black px-2 py-1">
                                  <div className="font-bold">
                                    {r.jawatanRasmi}
                                    {extractKokoUnitNameFromItem(r)
                                      ? ` — Unit: ${extractKokoUnitNameFromItem(r)}`
                                      : ''}
                                  </div>
                                  <div>{r.jawatankuasaInduk}</div>
                                </td>
                                <td className="border border-black px-2 py-1 text-center font-bold">
                                  {r.tahapBeban} ({r.mataBeban}m)
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <div className="border border-black px-3 py-1.5 italic">
                          Tiada lantikan Penyelaras Utama direkodkan bagi Sesi {selectedAcademicYear}.
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="font-black uppercase bg-slate-100 border border-black px-2.5 py-1 text-[11px]">
                        B. LANTIKAN AHLI JAWATANKUASA (AJK) ({ahliRoles.length} JAWATANKUASA &bull; {ahliRoles.length} MATA)
                      </div>
                      {ahliRoles.length > 0 || extraCoOnlyRows.length > 0 ? (
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-50">
                              <th className="border border-black px-2 py-1 w-8 text-center">Bil</th>
                              <th className="border border-black px-2 py-1 text-left w-28">Kod MySG</th>
                              <th className="border border-black px-2 py-1 text-left">Jawatankuasa Induk</th>
                              <th className="border border-black px-2 py-1 text-left w-52">Peranan</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ahliRoles.map((r, i) => {
                              const unitNames =
                                coUnitsByInduk.get(normalizeJawatankuasaIndukKey(r.jawatankuasaInduk)) || [];
                              return (
                                <tr key={`ajk_${r.kodMySG}_${i}`}>
                                  <td className="border border-black px-2 py-1 text-center">{i + 1}</td>
                                  <td className="border border-black px-2 py-1 font-mono font-bold">{r.kodMySG}</td>
                                  <td className="border border-black px-2 py-1 font-bold">
                                    {r.jawatankuasaInduk}
                                    {unitNames.length > 0 && (
                                      <div className="text-[10px] font-normal mt-0.5">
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
                                <tr key={`hub_extra_co_${it.kodMySG}_${eIdx}`}>
                                  <td className="border border-black px-2 py-1 text-center">
                                    {ahliRoles.length + eIdx + 1}
                                  </td>
                                  <td className="border border-black px-2 py-1 font-mono font-bold">
                                    {it.kodMySG}
                                  </td>
                                  <td className="border border-black px-2 py-1 font-bold">
                                    {it.jawatankuasaInduk}
                                    {unitName && (
                                      <div className="text-[10px] font-normal mt-0.5">
                                        Unit: {unitName}
                                      </div>
                                    )}
                                  </td>
                                  <td className="border border-black px-2 py-1">
                                    Guru Penasihat Bersama (Teras JK sama · 0m)
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      ) : (
                        <div className="border border-black px-3 py-1.5 italic">
                          Tiada keahlian AJK tambahan direkodkan bagi Sesi {selectedAcademicYear}.
                        </div>
                      )}
                    </div>

                    <p>
                      3. Semoga dengan pelantikan ini, tuan/puan dapat melaksanakan amanah dan tanggungjawab secara profesional demi kecemerlangan murid dan sekolah.
                    </p>
                    <div className="font-bold">
                      &ldquo;MALAYSIA MADANI&rdquo;
                      <br />
                      &ldquo;BERKHIDMAT UNTUK NEGARA&rdquo;
                    </div>
                    <div className="pt-3">
                      <div>Saya yang menjalankan amanah,</div>
                      <div className="mt-8 border-b border-black w-52" />
                      <div className="font-black uppercase mt-1">({principalName})</div>
                      <div>Guru Besar, {effectiveSchoolName}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
          <>

          {/* A4 OFFICIAL SURAT LANTIKAN MYSG + KERATAN AKUAN PENERIMAAN */}
          <div
            id="ai-setiausaha-lantikan-sheet"
            className="bg-white text-black rounded-2xl p-8 sm:p-10 shadow-2xl border border-slate-200 max-w-[794px] mx-auto space-y-4 text-xs leading-relaxed"
          >
            {/* Official Letterhead */}
            <div className="border-b-2 border-black pb-3 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <SchoolLogo
                  src={effectiveSchoolLogo || undefined}
                  schoolCode={effectiveSchoolCode}
                  className="w-16 h-16 bg-white border-slate-300 shrink-0"
                />
                <div>
                  <div className="text-base font-black uppercase tracking-wide">
                    {effectiveSchoolName}
                  </div>
                  <div className="text-[11px] font-bold text-slate-700">
                    KOD SEKOLAH: {effectiveSchoolCode} &bull; KEMENTERIAN PENDIDIKAN MALAYSIA
                  </div>
                  <div className="text-[11px] text-slate-600">
                    96350 Balingian, Mukah, Sarawak
                  </div>
                </div>
              </div>
              <div className="border-2 border-black px-3 py-1 text-center shrink-0">
                <div className="text-[10px] font-black uppercase">WATIKAH PELANTIKAN MYSG</div>
                <div className="text-[10px] font-bold">SESI {selectedAcademicYear}</div>
              </div>
            </div>

            <div className="flex justify-between pt-1">
              <div>
                <strong>Ruj. Kami:</strong> {lantikanRujKami}
              </div>
              <div>
                <strong>Tarikh:</strong> {lantikanTarikhSurat}
              </div>
            </div>

            <div>
              <div>Kepada,</div>
              <div className="font-black uppercase text-sm">
                {lantikanMode === 'INDIVIDU_BERSEPADU'
                  ? selectedTeacherLantikanSummary.teacherName
                  : selectedPortfolio.assignedTeacherName || selectedTeacherLantikanSummary.teacherName}
              </div>
              <div>Pegawai Perkhidmatan Pendidikan,</div>
              <div>{effectiveSchoolName}</div>
            </div>

            <div>Tuan / Puan,</div>

            {lantikanMode === 'KUASA_MEROTAN_LAMPIRAN_A' ? (
              <div className="space-y-3">
                <div className="font-black underline uppercase text-xs">
                  SURAT PENURUNAN KUASA MEROTAN MURID (LAMPIRAN A — SURAT PEKELILING IKHTISAS BIL. 7/2003: KUASA GURU MEROTAN MURID) BAGI SESI PERSEKOLAHAN {selectedAcademicYear}
                </div>
                <p>Dengan segala hormatnya perkara di atas adalah dirujuk.</p>
                <p>
                  2. Merujuk kepada <strong>Peraturan 5, Peraturan-Peraturan Pelajaran (Disiplin Sekolah) 1959</strong> di bawah Ordinan Pelajaran 1957 serta <strong>Surat Pekeliling Ikhtisas Bil. 7/2003 (Kuasa Guru Merotan Murid)</strong>, saya selaku Guru Besar <strong>{effectiveSchoolName}</strong> dengan ini menurunkan kuasa secara rasmi kepada tuan/puan,{' '}
                  <strong>{selectedTeacherLantikanSummary.teacherName}</strong>, untuk melaksanakan hukuman rotan ke atas murid lelaki yang melakukan kesalahan berat bagi Sesi Persekolahan {selectedAcademicYear}.
                </p>
                <div className="border-2 border-black p-3 bg-slate-50 space-y-1.5 text-[11px]">
                  <div className="font-black uppercase underline">
                    SYARAT-SYARAT MANDATORI PELAKSANAAN HUKUMAN ROTAN (SPI BIL. 7/2003):
                  </div>
                  <div>
                    1. Hukuman rotan adalah <strong>DILARANG SAMA SEKALI</strong> dikenakan ke atas <strong>MURID PEREMPUAN</strong>.
                  </div>
                  <div>
                    2. Hukuman rotan ke atas murid lelaki hendaklah dilaksanakan secara tertutup (bukan di khalayak ramai / perhimpunan) dengan <strong>disaksikan oleh sekurang-kurangnya seorang guru lain (Saksi)</strong>.
                  </div>
                  <div>
                    3. Sebatan rotan yang ringan hanya dibenarkan pada bahagian <strong>Tapak Tangan</strong> atau <strong>Punggung yang Berlapik Pakaian</strong> dengan had maksimum <strong>3 kali sebatan</strong> sahaja.
                  </div>
                  <div>
                    4. Setiap pelaksanaan hukuman rotan wajib direkodkan dengan serta-merta di dalam <strong>Buku / Rekod Sulit Hukuman Rotan (SKAS 3.3.2.1)</strong> dengan menyatakan tarikh, jenis kesalahan, bilangan sebatan, nama pelaksana dan tandatangan saksi.
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="font-black underline uppercase text-xs">
                  PELANTIKAN RASMI JAWATANKUASA PENGURUSAN SEKOLAH (MYSG &amp; SKPM KUALITI@SEKOLAH) BAGI SESI PERSEKOLAHAN {selectedAcademicYear}
                </div>

                <p>Dengan segala hormatnya perkara di atas adalah dirujuk.</p>

                <p>
                  2. Sukacita dimaklumkan bahawa pihak pengurusan <strong>{effectiveSchoolName}</strong> dengan kuasa yang diberikan melantik tuan/puan secara rasmi untuk menjalankan tugas dalam Jawatankuasa Pengurusan Sekolah bagi <strong>Sesi Persekolahan {selectedAcademicYear}</strong> seperti perincian berikut:
                </p>

                {lantikanMode === 'INDIVIDU_BERSEPADU' ? (
                  <div className="space-y-3">
                    {/* Table A: Penyelaras Utama */}
                    <div>
                      <div className="font-black uppercase bg-slate-100 border border-black px-2.5 py-1 text-[11px] flex items-center justify-between">
                        <span>
                          A. LANTIKAN PENYELARAS / SETIAUSAHA / KETUA PANITIA ({selectedTeacherLantikanSummary.penyelarasMata} MATA)
                        </span>
                        <span>
                          JUMLAH KESELURUHAN (PENYELARAS + AJK): {selectedTeacherLantikanSummary.totalMata} MATA
                        </span>
                      </div>
                      {selectedTeacherLantikanSummary.penyelarasRoles.length > 0 ? (
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-50">
                              <th className="border border-black px-2 py-1 w-8 text-center">Bil</th>
                              <th className="border border-black px-2 py-1 text-left w-36">Kod MySG</th>
                              <th className="border border-black px-2 py-1 text-left">
                                Jawatankuasa &amp; Jawatan Rasmi
                              </th>
                              <th className="border border-black px-2 py-1 text-left">
                                Perincian Tugas MySG &amp; Standard SKPM
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedTeacherLantikanSummary.penyelarasRoles.map((r, i) => (
                              <tr key={`${r.kodMySG}_${i}`}>
                                <td className="border border-black px-2 py-1 text-center">{i + 1}</td>
                                <td className="border border-black px-2 py-1 font-mono font-bold">
                                  {r.kodMySG}
                                </td>
                                <td className="border border-black px-2 py-1">
                                  <div className="font-bold">
                                    {r.jawatanRasmi}
                                    {extractKokoUnitNameFromItem(r)
                                      ? ` — Unit: ${extractKokoUnitNameFromItem(r)}`
                                      : ''}
                                  </div>
                                  <div>{r.jawatankuasaInduk}</div>
                                </td>
                                <td className="border border-black px-2 py-1">
                                  <div>{r.perincianTugas}</div>
                                  <div className="text-[10px] font-bold text-slate-600">
                                    {r.skpmCodeDisplay} ({r.tahapBeban} &bull; {r.mataBeban}m)
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <div className="border border-black px-3 py-1.5 italic">
                          Tiada lantikan Penyelaras Utama direkodkan dalam Master Data bagi Sesi {selectedAcademicYear}.
                        </div>
                      )}
                    </div>

                    {/* Table B: Ahli Jawatankuasa (AJK) */}
                    <div>
                      <div className="font-black uppercase bg-slate-100 border border-black px-2.5 py-1 text-[11px]">
                        B. LANTIKAN AHLI JAWATANKUASA (AJK) ({selectedTeacherLantikanSummary.ahliRoles.length} JAWATANKUASA &bull; 1 MATA / AJK = {selectedTeacherLantikanSummary.ahliMata} MATA BEBAN)
                      </div>
                      {selectedTeacherLantikanSummary.ahliRoles.length > 0 ? (
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-50">
                              <th className="border border-black px-2 py-1 w-8 text-center">Bil</th>
                              <th className="border border-black px-2 py-1 text-left w-36">Kod MySG</th>
                              <th className="border border-black px-2 py-1 text-left">
                                Jawatankuasa Induk
                              </th>
                              <th className="border border-black px-2 py-1 text-left">
                                Peranan &amp; Rujukan SKPM
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedTeacherLantikanSummary.ahliRoles.map((r, i) => (
                              <tr key={`ajk_${r.kodMySG}_${i}`}>
                                <td className="border border-black px-2 py-1 text-center">{i + 1}</td>
                                <td className="border border-black px-2 py-1 font-mono font-bold">
                                  {r.kodMySG}
                                </td>
                                <td className="border border-black px-2 py-1 font-bold">
                                  {r.jawatankuasaInduk}
                                </td>
                                <td className="border border-black px-2 py-1">
                                  Ahli Jawatankuasa (AJK &bull; 1m) &bull; {r.skpmCodeDisplay}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <div className="border border-black px-3 py-1.5 italic">
                          Tiada keahlian Ahli Jawatankuasa (AJK) tambahan direkodkan bagi Sesi {selectedAcademicYear}.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <table className="w-full border-collapse border border-black text-xs">
                    <tbody>
                      <tr>
                        <td className="border border-black px-3 py-1.5 font-bold bg-slate-50 w-44">
                          Kod Portfolio MySG
                        </td>
                        <td className="border border-black px-3 py-1.5 font-mono font-bold">
                          {selectedPortfolio.kodMySG}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                          Jawatankuasa Induk
                        </td>
                        <td className="border border-black px-3 py-1.5 font-bold">
                          {selectedPortfolio.jawatankuasaInduk}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                          Jawatan Rasmi
                        </td>
                        <td className="border border-black px-3 py-1.5 font-bold">
                          {selectedPortfolio.jawatanRasmi}
                          {extractKokoUnitNameFromItem(selectedPortfolio)
                            ? ` — Unit: ${extractKokoUnitNameFromItem(selectedPortfolio)}`
                            : ''}{' '}
                          ({selectedPortfolio.tahapBeban} &bull; {selectedPortfolio.mataBeban} Mata)
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                          Rujukan Standard SKPM
                        </td>
                        <td className="border border-black px-3 py-1.5">
                          {selectedPortfolio.skpmCodeDisplay} — {selectedPortfolio.skpmAspekTitle}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                          Perincian Tugas MySG
                        </td>
                        <td className="border border-black px-3 py-1.5">
                          {selectedPortfolio.perincianTugas}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-black px-3 py-1.5 font-bold bg-slate-50">
                          Senarai Ahli Jawatankuasa
                        </td>
                        <td className="border border-black px-3 py-1.5">
                          {(selectedPortfolio.ahliList || []).length > 0
                            ? (selectedPortfolio.ahliList || []).map((a) => a.teacherName).join(', ')
                            : 'Tiada AJK tambahan direkodkan'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                )}
              </>
            )}

            <p>
              3. Semoga dengan pelantikan ini, tuan/puan dapat melaksanakan amanah dan tanggungjawab secara profesional demi kecemerlangan murid dan sekolah.
            </p>

            <div className="font-bold">
              &ldquo;MALAYSIA MADANI&rdquo;
              <br />
              &ldquo;BERKHIDMAT UNTUK NEGARA&rdquo;
            </div>

            <div className="pt-3">
              <div>Saya yang menjalankan amanah,</div>
              <div className="mt-8 border-b border-black w-52" />
              <div className="font-black uppercase mt-1">({principalName})</div>
              <div>Guru Besar, {effectiveSchoolName}</div>
            </div>

            {/* TEAR-OFF SURAT AKUAN PENERIMAAN LANTIKAN */}
            <div className="pt-4 mt-4 border-t-2 border-dashed border-black space-y-2 text-[11px]">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-600">
                <span className="flex items-center gap-1">
                  <Scissors className="w-3.5 h-3.5" />
                  <span>KERATAN AKUAN PENERIMAAN LANTIKAN (POTONG &amp; KEMBALIKAN KEPADA PK PENTADBIRAN)</span>
                </span>
                <span>SESI {selectedAcademicYear}</span>
              </div>

              <div className="font-black uppercase underline text-center">
                SURAT AKUAN PENERIMAAN PELANTIKAN JAWATANKUASA PENGURUSAN SEKOLAH (MYSG) SESI {selectedAcademicYear}
              </div>

              <p>
                Saya,{' '}
                <strong>
                  {lantikanMode === 'INDIVIDU_BERSEPADU'
                    ? selectedTeacherLantikanSummary.teacherName
                    : selectedPortfolio.assignedTeacherName || selectedTeacherLantikanSummary.teacherName}
                </strong>
                , dengan ini mengesahkan bahawa saya <strong>MENERIMA</strong> pelantikan rasmi dalam Jawatankuasa Pengurusan Sekolah bagi Sesi Persekolahan {selectedAcademicYear} seperti yang dinyatakan dalam surat rujukan <strong>{lantikanRujKami}</strong> dan berjanji akan melaksanakan amanah tersebut mengikut piawaian SKPM Kualiti@Sekolah.
              </p>

              <div className="grid grid-cols-2 gap-8 pt-4">
                <div>
                  <div>Tandatangan Guru: ................................................</div>
                  <div className="mt-1">
                    Nama:{' '}
                    <strong>
                      {lantikanMode === 'INDIVIDU_BERSEPADU'
                        ? selectedTeacherLantikanSummary.teacherName
                        : selectedPortfolio.assignedTeacherName || selectedTeacherLantikanSummary.teacherName}
                    </strong>
                  </div>
                </div>
                <div>
                  <div>Tarikh: ................................................</div>
                  <div className="mt-1">Disaksikan oleh: Guru Besar / PK Pentadbiran</div>
                </div>
              </div>
            </div>
          </div>
          </>
          )}
        </div>
      )}
      </div>
      )}

      {/* MODAL PENGHANTARAN PAPARAN MAKLUMAN & WHATSAPP RASMI */}
      {memoWaModalData && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-emerald-500/60 rounded-3xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    Berjaya Dihantar ke Paparan Makluman (Teras {memoWaModalData.pillar})
                  </span>
                </div>
                <h3 className="text-base font-black text-white mt-1.5 uppercase">
                  📲 Penghantaran WhatsApp &amp; Paparan Makluman Rasmi
                </h3>
                <p className="text-xs text-slate-400">
                  {memoWaModalData.title} &bull; {memoWaModalData.tarikh} ({memoWaModalData.masa})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMemoWaModalData(null)}
                className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
              >
                ✕ Tutup
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-950/50 border border-emerald-700/50 text-xs text-emerald-200 space-y-1">
              <div className="font-black">
                ✅ Status Paparan Makluman Sekolah:
              </div>
              <div>
                Mesyuarat ini telah direkodkan secara langsung di bawah komponen{' '}
                <strong className="text-amber-300">{memoWaModalData.pillar}</strong> ({memoWaModalData.jawatankuasaInduk}) untuk{' '}
                <strong>{memoWaModalData.recipients.length} orang guru terpilih</strong>.
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-black uppercase text-slate-300">
                  Teks Rasmi WhatsApp (Boleh Disunting Sebelum Hantar):
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      if (navigator.clipboard) {
                        await navigator.clipboard.writeText(memoWaModalData.waText);
                      }
                    } catch {
                      const ta = document.createElement('textarea');
                      ta.value = memoWaModalData.waText;
                      document.body.appendChild(ta);
                      ta.select();
                      document.execCommand('copy');
                      document.body.removeChild(ta);
                    }
                    setWaTextCopied(true);
                  }}
                  className="px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black cursor-pointer"
                >
                  {waTextCopied ? '✅ Teks Disalin!' : '📋 Salin Teks WhatsApp'}
                </button>
              </div>

              <textarea
                rows={7}
                value={memoWaModalData.waText}
                onChange={(e) => {
                  setWaTextCopied(false);
                  setMemoWaModalData({
                    ...memoWaModalData,
                    waText: e.target.value,
                  });
                }}
                className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 text-xs text-slate-200 font-mono leading-relaxed"
              />
            </div>

            {/* Direct Group Share Button */}
            <div className="flex flex-wrap gap-2.5">
              <a
                href={`https://api.whatsapp.com/send?text=${encodeURIComponent(memoWaModalData.waText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/30 transition"
              >
                <Send className="w-4 h-4" />
                <span>📲 Hantar ke Kumpulan WhatsApp Sekolah (Buka WhatsApp)</span>
              </a>
            </div>

            {/* Individual Recipient WhatsApp Dispatch List */}
            {memoWaModalData.recipients.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-[11px] font-black uppercase text-indigo-300">
                  Hantar Terus WhatsApp Kepada Penerima Terpilih ({memoWaModalData.recipients.length} Guru):
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/80 bg-slate-950 border border-slate-800 rounded-2xl">
                  {memoWaModalData.recipients.map((r, i) => (
                    <div
                      key={`${r.teacherId}_${i}`}
                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {i + 1}. {r.teacherName}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {r.committeeRole} {r.phone ? `• +${r.phone}` : '• (Tiada No. Telefon)'}
                        </div>
                      </div>
                      <a
                        href={
                          r.phone
                            ? `https://wa.me/${r.phone}?text=${encodeURIComponent(memoWaModalData.waText)}`
                            : `https://api.whatsapp.com/send?text=${encodeURIComponent(memoWaModalData.waText)}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 text-[11px] font-black shrink-0 transition"
                      >
                        📲 WhatsApp
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BORANG SPPK 1, 2 & 3 MODAL */}
      <SPPKCompetitionFormsModal
        isOpen={Boolean(sppkModalData)}
        onClose={() => setSppkModalData(null)}
        schoolCode={effectiveSchoolCode}
        schoolName={effectiveSchoolName}
        schoolLogo={effectiveSchoolLogo}
        schoolSettings={schoolSettings}
        currentUser={currentUser}
        initialData={sppkModalData}
      />
    </div>
  );
};

export default AISetiausahaHub;
