import React from 'react';
import {
  playEggTapSfx,
  playEggHatchFanfareSfx,
  playHandshakeSfx,
  playFeedBiteSfx,
  playWaterDrinkSfx,
  speakPetEncouragement,
  ensureBgmStartedOnInteraction,
} from './petAudio';

export type SahsiahRuleCategory = 'MERIT' | 'RINGAN' | 'SEDERHANA' | 'BERAT';

export interface MeritDemeritRule {
  code: string;
  category: SahsiahRuleCategory;
  type: 'MERIT' | 'DEMERIT';
  titleMs: string;
  titleZh: string;
  descBm: string;
  descZh: string;
  points: number; // Positive for MERIT, Negative for RINGAN / SEDERHANA / BERAT
  coinsReward: number; // +0.5 * points for MERIT, 0 for demerits
  spiReference?: string;
  isActive?: boolean;
}

export interface PetSpeciesItem {
  id: string;
  name: string;
  nameZh: string;
  nameMs: string;
  nameBm: string;
  folder: string; // Matches /pets/${pet.folder}/${stage}.webp
  folderName: string; // Alias for folder
  element: 'FIRE' | 'WATER' | 'NATURE' | 'LIGHT' | 'COSMIC' | 'EARTH';
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

export type PetInteractionType = 'FEED' | 'HANDSHAKE' | 'TEASE' | 'TALK' | 'PLAY';
export type PetInteractionId = PetInteractionType;

export interface PetInteractionMeta {
  id: PetInteractionType;
  type: PetInteractionType;
  labelZh: string;
  labelMs: string;
  labelBm: string;
  costCoins: number;
  coinCost: number;
  emoji: string;
  animationClass: string;
  speechBubbles: Array<{ zh: string; ms: string }>;
}

// ============================================================================
// 1. BUILT-IN COMPLETE《SPI Bil. 7/2003》MERIT & DEMERIT RULES LIBRARY
// Covers M-01 ~ M-21 (Merit), R-01 ~ R-27 (Ringan), S-01 ~ S-10 (Sederhana), B-01 ~ B-35 (Berat)
// ============================================================================
const RAW_SPI_MERIT_DEMERIT_RULES: Array<{
  code: string;
  category: SahsiahRuleCategory;
  titleMs: string;
  titleZh: string;
  points: number;
  coinsReward: number;
  spiReference?: string;
}> = [
  // -------------------- A. MERIT / AMALAN BAIK (M-01 ~ M-21) --------------------
  { code: 'M-01', category: 'MERIT', titleMs: 'Membantu guru mengemas bilik darjah / membawa buku', titleZh: '主动协助老师整理课室或搬运作业', points: 2, coinsReward: 1.0, spiReference: 'SSDM Amalan Baik' },
  { code: 'M-02', category: 'MERIT', titleMs: 'Menjaga kebersihan kelas & kawasan sekolah secara sukarela', titleZh: '自发维护班级与校园环境整洁（3K模范）', points: 2, coinsReward: 1.0, spiReference: 'SSDM Amalan Baik' },
  { code: 'M-03', category: 'MERIT', titleMs: 'Menyiapkan tugasan / kerja rumah dengan kemas & tepat masa', titleZh: '按时且高质量完成课业与练习', points: 2, coinsReward: 1.0, spiReference: 'Kurikulum & Sahsiah' },
  { code: 'M-04', category: 'MERIT', titleMs: 'Menunjukkan sikap sopan santun, memberi salam & hormat guru', titleZh: '礼貌待人、主动向师长问好、尊师重道', points: 1, coinsReward: 0.5, spiReference: 'Amalan Sivik KPM' },
  { code: 'M-05', category: 'MERIT', titleMs: 'Memulangkan barang yang dijumpai (Jujur & Amanah)', titleZh: '拾金不昧、诚实守信归还失物', points: 4, coinsReward: 2.0, spiReference: 'SSDM Nilai Murni' },
  { code: 'M-06', category: 'MERIT', titleMs: 'Membantu rakan sebaya dalam pembelajaran (Mentor-Mentee)', titleZh: '热心帮助同学温习功课与互助学习', points: 2, coinsReward: 1.0, spiReference: 'Program Penyayang' },
  { code: 'M-07', category: 'MERIT', titleMs: 'Kehadiran penuh bulanan tanpa lewat ke sekolah', titleZh: '全月全勤且零迟到（守时模范）', points: 4, coinsReward: 2.0, spiReference: 'HEM Kehadiran' },
  { code: 'M-08', category: 'MERIT', titleMs: 'Melaksanakan tugas Pengawas / Ketua Kelas / Pustakawan dengan cemerlang', titleZh: '尽责履行巡察员/班长/图书管理员职责', points: 4, coinsReward: 2.0, spiReference: 'Kepimpinan Murid' },
  { code: 'M-09', category: 'MERIT', titleMs: 'Hadir dan aktif dalam perjumpaan mingguan Kokurikulum', titleZh: '积极出席并参与每周课外活动集会', points: 2, coinsReward: 1.0, spiReference: 'PAJSK & SKAS 3.2' },
  { code: 'M-10', category: 'MERIT', titleMs: 'Mencapai Tahap Penguasaan Cemerlang (TP5 / TP6) dalam PBD', titleZh: '课堂评估 (PBD) 荣获优异掌握级别 (TP5/TP6)', points: 3, coinsReward: 1.5, spiReference: 'Kurikulum PBD' },
  { code: 'M-11', category: 'MERIT', titleMs: 'Pencapaian Cemerlang Gred A / Peningkatan Ketara dalam UASA', titleZh: 'UASA 评估考获 A 等或成绩显著进步', points: 4, coinsReward: 2.0, spiReference: 'Kurikulum UASA' },
  { code: 'M-12', category: 'MERIT', titleMs: 'Pencapaian Cemerlang Gred A dalam Pentaksiran Prasekolah Inspirasi', titleZh: '学前班评估 (Prasekolah) 考获优异 A 等表现', points: 3, coinsReward: 1.5, spiReference: 'Prasekolah Inspirasi' },
  { code: 'M-13', category: 'MERIT', titleMs: 'Mewakili sekolah dalam pertandingan peringkat Daerah / Bahagian', titleZh: '代表学校参加县级/省际学术或课外比赛', points: 5, coinsReward: 2.5, spiReference: 'Kokurikulum & Akademik' },
  { code: 'M-14', category: 'MERIT', titleMs: 'Mewakili sekolah peringkat Negeri / Kebangsaan / Antarabangsa', titleZh: '代表学校出征州级/全国/国际赛事争光', points: 8, coinsReward: 4.0, spiReference: 'Kemenjadian Murid Std 5' },
  { code: 'M-15', category: 'MERIT', titleMs: 'Menerima Sijil Penghargaan / Pencapaian / Pengiktirafan Rasmi', titleZh: '荣获学校官方表扬状/成就文凭 (Penjana Sijil)', points: 4, coinsReward: 2.0, spiReference: 'Penjana Sijil Rasmi' },
  { code: 'M-16', category: 'MERIT', titleMs: 'Menyertai kempen kitar semula / kelestarian alam sekitar sekolah', titleZh: '积极响应校园环保回收与美化植物角', points: 2, coinsReward: 1.0, spiReference: '3K & Amalan Sivik' },
  { code: 'M-17', category: 'MERIT', titleMs: 'Menjaga buku teks SPBT dan harta benda sekolah dengan baik', titleZh: '爱护贷书 (SPBT) 及学校公物桌椅', points: 2, coinsReward: 1.0, spiReference: 'HEM SPBT' },
  { code: 'M-18', category: 'MERIT', titleMs: 'Berani bertanya soalan KBAT & aktif menjawab di dalam kelas', titleZh: '课堂上勇于高阶提问 (KBAT) 与踊跃发言', points: 2, coinsReward: 1.0, spiReference: 'PdPc SKAS 4.1' },
  { code: 'M-19', category: 'MERIT', titleMs: 'Membaca dan merekod bahan bacaan NILAM melebihi sasaran', titleZh: '积极阅读并超额完成 NILAM 阅读记录', points: 3, coinsReward: 1.5, spiReference: 'PSS & NILAM' },
  { code: 'M-20', category: 'MERIT', titleMs: 'Menunjukkan keprihatinan membantu murid yang cedera / sakit', titleZh: '富有同理心、主动关怀并照顾不适同学', points: 3, coinsReward: 1.5, spiReference: 'Sekolah Penyayang' },
  { code: 'M-21', category: 'MERIT', titleMs: 'Anugerah Khas Sahsiah Terpuji Guru Besar / Pentadbir', titleZh: '校长/行政团队特别嘉许品行楷模奖', points: 10, coinsReward: 5.0, spiReference: 'Std 5.3 Sahsiah Mithali' },

  // -------------------- B. SALAH LAKU RINGAN (R-01 ~ R-27) --------------------
  { code: 'R-01', category: 'RINGAN', titleMs: 'Lewat hadir ke sekolah tanpa sebab munasabah', titleZh: '无故迟到到校', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-02', category: 'RINGAN', titleMs: 'Lewat masuk ke kelas selepas waktu rehat / pertukaran waktu', titleZh: '下课后或换节时迟进课室', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-03', category: 'RINGAN', titleMs: 'Tidak memakai pakaian seragam sekolah dengan lengkap / kemas', titleZh: '校服穿着不整齐或未佩戴校徽/名牌', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-04', category: 'RINGAN', titleMs: 'Berkuku panjang atau mewarnakan kuku', titleZh: '留长指甲或涂染指甲', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-05', category: 'RINGAN', titleMs: 'Rambut panjang / fesyen rambut tidak mengikut peraturan KPM', titleZh: '头发过长或发型不符合教育部规范', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-06', category: 'RINGAN', titleMs: 'Tidak membawa buku teks / buku latihan / alat tulis ke kelas', titleZh: '未带课本、作业簿或文具上课', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-07', category: 'RINGAN', titleMs: 'Tidak menyiapkan kerja rumah / tugasan yang diberikan guru', titleZh: '未按时完成老师布置的功课或作业', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-08', category: 'RINGAN', titleMs: 'Bising atau mengganggu tumpuan pembelajaran di dalam bilik darjah', titleZh: '在课堂上喧哗吵闹、影响教学秩序', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-09', category: 'RINGAN', titleMs: 'Membuang sampah merata-rata di dalam kelas atau kawasan sekolah', titleZh: '在课室或校园内乱丢垃圾', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-10', category: 'RINGAN', titleMs: 'Makan atau minum di dalam kelas semasa sesi PdP berlangsung', titleZh: '上课期间在课室内擅自进食', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-11', category: 'RINGAN', titleMs: 'Keluar dari bilik darjah tanpa pas keluar / kebenaran guru', titleZh: '未经老师许可或未佩通行证擅自离开课室', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-12', category: 'RINGAN', titleMs: 'Tidak menjalankan tugas kebersihan harian kelas (Jadual Bertugas)', titleZh: '逃避或未履行班级值日生清洁工作', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-13', category: 'RINGAN', titleMs: 'Berlari-lari atau bermain secara berbahaya di koridor / tangga', titleZh: '在走廊或楼梯追逐奔跑危及安全', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-14', category: 'RINGAN', titleMs: 'Membawa mainan / komik / barang bukan PdP tanpa kebenaran', titleZh: '未经许可携带玩具、漫画或无关物品到校', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-15', category: 'RINGAN', titleMs: 'Memakai barang kemas / perhiasan diri yang dilarang ke sekolah', titleZh: '佩戴违禁首饰或饰物到校', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-16', category: 'RINGAN', titleMs: 'Tidak beratur atau bising semasa perhimpunan rasmi sekolah', titleZh: '周会集队时不守秩序或交头接耳', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-17', category: 'RINGAN', titleMs: 'Tidur atau tidak memberi perhatian di dalam kelas tanpa sebab kesihatan', titleZh: '非身体不适在课堂上睡觉或心不在焉', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-18', category: 'RINGAN', titleMs: 'Tidak memakai pakaian sukan / PJ yang betul pada waktu PJ', titleZh: '体育课未穿规定的运动服装', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-19', category: 'RINGAN', titleMs: 'Membazir air atau elektrik di tandas / bilik darjah', titleZh: '在洗手间玩水或未随手关闭课室风扇电源', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-20', category: 'RINGAN', titleMs: 'Menggunakan bahasa kurang sopan terhadap rakan sebaya', titleZh: '对同学使用不礼貌言语或起绰号', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-21', category: 'RINGAN', titleMs: 'Tidak membalut buku teks SPBT atau menconteng sedikit halaman', titleZh: '未包妥政府贷书 (SPBT) 或轻微涂画', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-22', category: 'RINGAN', titleMs: 'Berada di kawasan larangan (kantin/padang) luar waktu rehat', titleZh: '非下课时间逗留在食堂或操场禁区', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-23', category: 'RINGAN', titleMs: 'Tidak hadir aktiviti Kokurikulum tanpa surat makluman ibu bapa', titleZh: '无故缺席课外活动且无家长请假信', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-24', category: 'RINGAN', titleMs: 'Mengusik atau menyembunyikan alat tulis / barang rakan', titleZh: '恶作剧捉弄同学或藏匿同学文具', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-25', category: 'RINGAN', titleMs: 'Cuai menjaga kebersihan meja dan laci sendiri', titleZh: '个人书桌与抽屉脏乱未清理', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-26', category: 'RINGAN', titleMs: 'Menulis atau melukis di papan putih kelas tanpa kebenaran guru', titleZh: '未经许可在课室白板随意涂写', points: -1, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },
  { code: 'R-27', category: 'RINGAN', titleMs: 'Kesalahan ringan lain yang ditetapkan oleh Jawatankuasa Disiplin Sekolah', titleZh: '违反校规的其他轻度违纪行为', points: -2, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Ringan)' },

  // -------------------- C. SALAH LAKU SEDERHANA (S-01 ~ S-10) --------------------
  { code: 'S-01', category: 'SEDERHANA', titleMs: 'Melakukan kesalahan ringan yang sama melebihi 3 kali (Escalation SPI Bil. 7/2003)', titleZh: '累计 3 次或以上轻度违规自动升级为中度违规', points: -5, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-02', category: 'SEDERHANA', titleMs: 'Menipu, berbohong atau memalsukan tandatangan ibu bapa / penjaga', titleZh: '撒谎欺瞒师长或伪造家长签名', points: -6, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-03', category: 'SEDERHANA', titleMs: 'Ponteng kelas atau keluar kawasan aktiviti tanpa kebenaran', titleZh: '逃课或未经许可擅自脱离教学活动场地', points: -6, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-04', category: 'SEDERHANA', titleMs: 'Menconteng dinding atau merosakkan harta benda sekolah (Vandalisme ringan)', titleZh: '涂鸦墙面或损坏学校公物与桌椅', points: -8, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-05', category: 'SEDERHANA', titleMs: 'Bersikap biadab atau mengingkari arahan guru / pengawas', titleZh: '态度傲慢无礼、公然抗拒师长或巡察员指示', points: -8, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-06', category: 'SEDERHANA', titleMs: 'Meniru atau memberi tiru semasa ujian / pentaksiran UASA', titleZh: '在测验或 UASA 评估中作弊或协助作弊', points: -8, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-07', category: 'SEDERHANA', titleMs: 'Membawa telefon bimbit / peranti elektronik tanpa kebenaran rasmi', titleZh: '未经校方批准私自携带手机或电子游戏机到校', points: -6, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-08', category: 'SEDERHANA', titleMs: 'Mengeluarkan kata-kata kesat, lucah atau menghina rakan secara berterusan', titleZh: '使用粗俗秽语或恶意辱骂同学', points: -8, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-09', category: 'SEDERHANA', titleMs: 'Bergaduh mulut sehingga mencetuskan kekecohan di sekolah', titleZh: '激烈争吵起哄、严重扰乱校园安宁', points: -7, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },
  { code: 'S-10', category: 'SEDERHANA', titleMs: 'Kesalahan sederhana lain yang dirujuk kepada Guru Kaunseling & PK HEM', titleZh: '经训导处与辅导老师核定的其他中度违规', points: -6, coinsReward: 0, spiReference: 'SPI Bil. 7/2003 (Sederhana)' },

  // -------------------- D. SALAH LAKU BERAT — LAMPIRAN SPI BIL. 7/2003 (B-01 ~ B-35) --------------------
  { code: 'B-01', category: 'BERAT', titleMs: 'Menyimpan, membawa, mengedar atau menghisap rokok / vape', titleZh: '携带、藏匿、分发或吸食香烟/电子烟 (Vape)', points: -15, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#1)' },
  { code: 'B-02', category: 'BERAT', titleMs: 'Membuli, memeras ugut atau mengancam keselamatan murid lain', titleZh: '霸凌、勒索或恐吓威胁其他学生安全', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#2)' },
  { code: 'B-03', category: 'BERAT', titleMs: 'Bergaduh secara fizikal atau menyerang sehingga mendatangkan kecederaan', titleZh: '肢体打架斗殴或袭击他人致伤', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#3)' },
  { code: 'B-04', category: 'BERAT', titleMs: 'Mencuri wang atau harta benda warga sekolah', titleZh: '偷窃师长、同学或学校的钱财物品', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#4)' },
  { code: 'B-05', category: 'BERAT', titleMs: 'Membawa senjata berbahaya atau objek tajam yang mengancam keselamatan', titleZh: '携带危险武器或违禁利器到校', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#5)' },
  { code: 'B-06', category: 'BERAT', titleMs: 'Merosakkan harta benda sekolah atau guru dengan sengaja (Vandalisme berat)', titleZh: '蓄意蓄谋严重破坏学校公物或教师财物', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#6)' },
  { code: 'B-07', category: 'BERAT', titleMs: 'Melawan, mengugut atau memukul guru / pengawas sekolah', titleZh: '威吓、顶撞反抗或攻击师长与巡察员', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#7)' },
  { code: 'B-08', category: 'BERAT', titleMs: 'Berjudi atau terlibat dalam permainan pertaruhan wang di sekolah', titleZh: '在校园内聚众赌博或金钱赌注行为', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#8)' },
  { code: 'B-09', category: 'BERAT', titleMs: 'Ponteng sekolah berterusan / keluar kawasan sekolah tanpa kebenaran', titleZh: '长期无故旷课或擅自翻越离开校园', points: -15, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#9)' },
  { code: 'B-10', category: 'BERAT', titleMs: 'Membawa, menyimpan atau menyebarkan bahan lucah', titleZh: '携带、藏匿或传播色情不良刊物/影像', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#10)' },
  { code: 'B-11', category: 'BERAT', titleMs: 'Menganggotai kumpulan haram / kongsi gelap / gengsterisme', titleZh: '参与私会党、黑帮派系或校园帮派活动', points: -30, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#11)' },
  { code: 'B-12', category: 'BERAT', titleMs: 'Menyalahgunakan dadah, inhalan (hidu gam) atau bahan terlarang', titleZh: '滥用毒品、强力胶吸入剂或违禁药物', points: -30, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#12)' },
  { code: 'B-13', category: 'BERAT', titleMs: 'Membawa atau meminum minuman keras / beralkohol di kawasan sekolah', titleZh: '携带或饮用含酒精饮料', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#13)' },
  { code: 'B-14', category: 'BERAT', titleMs: 'Melakukan gangguan seksual atau tingkah laku tidak sopan melampau', titleZh: '涉及严重不当肢体骚扰或猥亵行为', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#14)' },
  { code: 'B-15', category: 'BERAT', titleMs: 'Buli siber (Cyberbullying), memfitnah atau mengaibkan warga sekolah di media sosial', titleZh: '网络霸凌、在社交媒体恶意造谣诽谤师生', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#15)' },
  { code: 'B-16', category: 'BERAT', titleMs: 'Menceroboh bilik guru, pejabat, makmal atau bilik khas tanpa kebenaran', titleZh: '擅自闯入教师办公室、行政处或特别室行窃/破坏', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#16)' },
  { code: 'B-17', category: 'BERAT', titleMs: 'Membakar atau bermain api / mercun yang membahayakan keselamatan sekolah', titleZh: '在校园玩火、燃放鞭炮危及公共安全', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#17)' },
  { code: 'B-18', category: 'BERAT', titleMs: 'Mengubah atau memalsukan dokumen rasmi sekolah / rekod markah', titleZh: '篡改或伪造学校公文及成绩档案', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#18)' },
  { code: 'B-19', category: 'BERAT', titleMs: 'Mengajak orang luar menceroboh kawasan sekolah untuk tujuan gaduh / gangguan', titleZh: '勾结校外人士闯入校园滋事', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#19)' },
  { code: 'B-20', category: 'BERAT', titleMs: 'Melakukan pemerasan wang perlindungan terhadap murid', titleZh: '向同学强索保护费或财物', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#20)' },
  { code: 'B-21', category: 'BERAT', titleMs: 'Menulis atau melukis kata-kata lucah / menghina di dinding sekolah', titleZh: '在校园墙面恶意涂写侮辱或猥亵字眼', points: -15, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#21)' },
  { code: 'B-22', category: 'BERAT', titleMs: 'Membuang atau merosakkan buku teks SPBT / peralatan PdP rakan dengan sengaja', titleZh: '蓄意丢弃或撕毁同学的课本与学习用具', points: -15, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#22)' },
  { code: 'B-23', category: 'BERAT', titleMs: 'Mengintai atau mengganggu privasi di tandas sekolah', titleZh: '在校园洗手间偷窥或严重侵犯他人隐私', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#23)' },
  { code: 'B-24', category: 'BERAT', titleMs: 'Menganjurkan pergaduhan berkumpulan di dalam atau luar pagar sekolah', titleZh: '煽动或组织群体斗殴事件', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#24)' },
  { code: 'B-25', category: 'BERAT', titleMs: 'Menghina agama, bangsa atau sensitiviti perkauman warga sekolah', titleZh: '发表侮辱宗教、族群或破坏团结之极端言论', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#25)' },
  { code: 'B-26', category: 'BERAT', titleMs: 'Merosakkan kenderaan guru atau kakitangan sekolah', titleZh: '蓄意刮损或破坏教职员车辆', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#26)' },
  { code: 'B-27', category: 'BERAT', titleMs: 'Membawa bahan letupan atau bahan kimia berbahaya tanpa kebenaran', titleZh: '私自携带危险化学品或易燃易爆物', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#27)' },
  { code: 'B-28', category: 'BERAT', titleMs: 'Menyamar sebagai guru / pentadbir untuk tujuan penipuan', titleZh: '冒充师长名义进行欺诈行为', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#28)' },
  { code: 'B-29', category: 'BERAT', titleMs: 'Mencuri kertas soalan ujian / pentaksiran sekolah', titleZh: '窃取学校考卷或评估机密资料', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#29)' },
  { code: 'B-30', category: 'BERAT', titleMs: 'Melakukan kekerasan fizikal terhadap murid Prasekolah / Tahap 1', titleZh: '欺凌或殴打低年级与学前班幼龄学童', points: -25, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#30)' },
  { code: 'B-31', category: 'BERAT', titleMs: 'Menyalahgunakan kemudahan ICT sekolah untuk menggodam / akses terlarang', titleZh: '恶意破坏学校电脑设施或进行非法入侵', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#31)' },
  { code: 'B-32', category: 'BERAT', titleMs: 'Menolak untuk menjalani sesi kaunseling & tindakan pemulihan berulang kali', titleZh: '屡劝不改且公然拒绝辅导与纪律处分程序', points: -15, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#32)' },
  { code: 'B-33', category: 'BERAT', titleMs: 'Melakukan kesalahan sederhana berulang melebihi 3 kali selepas amaran rasmi', titleZh: '收到书面警告后仍累计 3 次以上中度违纪', points: -15, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#33)' },
  { code: 'B-34', category: 'BERAT', titleMs: 'Mencemarkan nama baik sekolah di tempat awam secara serius', titleZh: '在校外公共场所做出严重损害校誉之行为', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#34)' },
  { code: 'B-35', category: 'BERAT', titleMs: 'Kesalahan berat lain di bawah Pekeliling Ikhtisas Bil. 7/2003 KPM', titleZh: '《SPI Bil. 7/2003》列明之其他严重违纪事项', points: -20, coinsReward: 0, spiReference: 'Lampiran SPI Bil. 7/2003 (#35)' },
];

export const DEFAULT_SPI_MERIT_DEMERIT_RULES: MeritDemeritRule[] = RAW_SPI_MERIT_DEMERIT_RULES.map(
  (r) => ({
    ...r,
    type: r.category === 'MERIT' ? 'MERIT' : 'DEMERIT',
    descBm: r.titleMs,
    descZh: r.titleZh,
    isActive: true,
  })
);

// ============================================================================
// 2. ALL 63 3D PET SPECIES 10-STAGE EVOLUTION CATALOG (/pets/${pet.folder}/${stage}.webp)
// Matches /pets/pets_manifest.json (zero Unicode Emoji placeholders!)
// ============================================================================
const RAW_63_PET_SPECIES: Array<{
  id: string;
  nameZh: string;
  nameMs: string;
  element: PetSpeciesItem['element'];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}> = [
  { id: 'pet_01', nameZh: '小柴犬', nameMs: 'Shiba Inu', element: 'EARTH', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#B45309' },
  { id: 'pet_02', nameZh: '橘猫', nameMs: 'Kucing Oren', element: 'FIRE', primaryColor: '#FB923C', secondaryColor: '#FFEDD5', accentColor: '#C2410C' },
  { id: 'pet_03', nameZh: '熊猫', nameMs: 'Panda Comel', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#ECFDF5', accentColor: '#047857' },
  { id: 'pet_04', nameZh: '九尾狐', nameMs: 'Rubah Ekor Sembilan', element: 'COSMIC', primaryColor: '#EC4899', secondaryColor: '#FCE7F3', accentColor: '#9D174D' },
  { id: 'pet_05', nameZh: '金龙', nameMs: 'Naga Emas', element: 'LIGHT', primaryColor: '#EAB308', secondaryColor: '#FEF9C3', accentColor: '#A16207' },
  { id: 'pet_06', nameZh: '独角兽', nameMs: 'Unicorn Pelangi', element: 'LIGHT', primaryColor: '#A855F7', secondaryColor: '#F3E8FF', accentColor: '#6B21A8' },
  { id: 'pet_07', nameZh: '小企鹅', nameMs: 'Penguin Artik', element: 'WATER', primaryColor: '#0EA5E9', secondaryColor: '#E0F2FE', accentColor: '#0369A1' },
  { id: 'pet_08', nameZh: '白兔', nameMs: 'Arnab Salji', element: 'LIGHT', primaryColor: '#F472B6', secondaryColor: '#FDF2F8', accentColor: '#BE185D' },
  { id: 'pet_09', nameZh: '小狮子', nameMs: 'Singa Diraja', element: 'FIRE', primaryColor: '#F97316', secondaryColor: '#FFEDD5', accentColor: '#9A3412' },
  { id: 'pet_10', nameZh: '小老虎', nameMs: 'Harimau Malaya', element: 'FIRE', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#92400E' },
  { id: 'pet_11', nameZh: '考拉', nameMs: 'Koala Rimba', element: 'NATURE', primaryColor: '#64748B', secondaryColor: '#F1F5F9', accentColor: '#334155' },
  { id: 'pet_12', nameZh: '小海豚', nameMs: 'Lumba-Lumba Biru', element: 'WATER', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#0E7490' },
  { id: 'pet_13', nameZh: '凤凰', nameMs: 'Burung Phoenix', element: 'FIRE', primaryColor: '#EF4444', secondaryColor: '#FEE2E2', accentColor: '#991B1B' },
  { id: 'pet_14', nameZh: '猫头鹰', nameMs: 'Burung Hantu Bijak', element: 'COSMIC', primaryColor: '#8B5CF6', secondaryColor: '#EDE9FE', accentColor: '#5B21B6' },
  { id: 'pet_15', nameZh: '小鹿', nameMs: 'Rusa Hutan', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#065F46' },
  { id: 'pet_16', nameZh: '松鼠', nameMs: 'Tupai Lincah', element: 'EARTH', primaryColor: '#D97706', secondaryColor: '#FEF3C7', accentColor: '#78350F' },
  { id: 'pet_17', nameZh: '小刺猬', nameMs: 'Landak Kecil', element: 'EARTH', primaryColor: '#A16207', secondaryColor: '#FEF9C3', accentColor: '#713F12' },
  { id: 'pet_18', nameZh: '小象', nameMs: 'Gajah Borneo', element: 'EARTH', primaryColor: '#3B82F6', secondaryColor: '#DBEAFE', accentColor: '#1E40AF' },
  { id: 'pet_19', nameZh: '长颈鹿', nameMs: 'Zirafah Savana', element: 'LIGHT', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#92400E' },
  { id: 'pet_20', nameZh: '小浣熊', nameMs: 'Rakun Pintar', element: 'EARTH', primaryColor: '#6366F1', secondaryColor: '#E0E7FF', accentColor: '#3730A3' },
  { id: 'pet_21', nameZh: '水獭', nameMs: 'Memerang Sungai', element: 'WATER', primaryColor: '#14B8A6', secondaryColor: '#CCFBF1', accentColor: '#115E59' },
  { id: 'pet_22', nameZh: '小海豹', nameMs: 'Anjing Laut Salji', element: 'WATER', primaryColor: '#38BDF8', secondaryColor: '#E0F2FE', accentColor: '#0369A1' },
  { id: 'pet_23', nameZh: '北极熊', nameMs: 'Beruang Kutub', element: 'WATER', primaryColor: '#0EA5E9', secondaryColor: '#F0F9FF', accentColor: '#075985' },
  { id: 'pet_24', nameZh: '棕熊', nameMs: 'Beruang Madu', element: 'EARTH', primaryColor: '#B45309', secondaryColor: '#FEF3C7', accentColor: '#78350F' },
  { id: 'pet_25', nameZh: '羊驼', nameMs: 'Alpaca Awan', element: 'LIGHT', primaryColor: '#EC4899', secondaryColor: '#FCE7F3', accentColor: '#9D174D' },
  { id: 'pet_26', nameZh: '小绵羊', nameMs: 'Biri-Biri Gebu', element: 'LIGHT', primaryColor: '#A855F7', secondaryColor: '#F3E8FF', accentColor: '#6B21A8' },
  { id: 'pet_27', nameZh: '哈士奇', nameMs: 'Husky Siberia', element: 'WATER', primaryColor: '#3B82F6', secondaryColor: '#DBEAFE', accentColor: '#1E3A8A' },
  { id: 'pet_28', nameZh: '金毛犬', nameMs: 'Golden Retriever', element: 'LIGHT', primaryColor: '#EAB308', secondaryColor: '#FEF9C3', accentColor: '#854D0E' },
  { id: 'pet_29', nameZh: '布偶猫', nameMs: 'Kucing Ragdoll', element: 'COSMIC', primaryColor: '#C084FC', secondaryColor: '#F3E8FF', accentColor: '#6B21A8' },
  { id: 'pet_30', nameZh: '三花猫', nameMs: 'Kucing Calico', element: 'FIRE', primaryColor: '#FB923C', secondaryColor: '#FFEDD5', accentColor: '#9A3412' },
  { id: 'pet_31', nameZh: '仓鼠', nameMs: 'Hamster Emas', element: 'EARTH', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#B45309' },
  { id: 'pet_32', nameZh: '龙猫', nameMs: 'Chinchilla Bintang', element: 'COSMIC', primaryColor: '#818CF8', secondaryColor: '#E0E7FF', accentColor: '#3730A3' },
  { id: 'pet_33', nameZh: '小恐龙', nameMs: 'Dino Comel', element: 'NATURE', primaryColor: '#22C55E', secondaryColor: '#DCFCE7', accentColor: '#166534' },
  { id: 'pet_34', nameZh: '翼龙', nameMs: 'Pterodactyl Langit', element: 'COSMIC', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#155E75' },
  { id: 'pet_35', nameZh: '小青蛙', nameMs: 'Katak Zamrud', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#065F46' },
  { id: 'pet_36', nameZh: '小乌龟', nameMs: 'Penyu Kristal', element: 'WATER', primaryColor: '#14B8A6', secondaryColor: '#CCFBF1', accentColor: '#115E59' },
  { id: 'pet_37', nameZh: '小鲸鱼', nameMs: 'Paus Bintang', element: 'WATER', primaryColor: '#2563EB', secondaryColor: '#DBEAFE', accentColor: '#1E3A8A' },
  { id: 'pet_38', nameZh: '小章鱼', nameMs: 'Sotong Karang', element: 'WATER', primaryColor: '#F43F5E', secondaryColor: '#FFE4E6', accentColor: '#9F1239' },
  { id: 'pet_39', nameZh: '蝴蝶仙子', nameMs: 'Rama-Rama Pelangi', element: 'NATURE', primaryColor: '#D946EF', secondaryColor: '#FAE8FF', accentColor: '#86198F' },
  { id: 'pet_40', nameZh: '小蜜蜂', nameMs: 'Lebah Rajin', element: 'LIGHT', primaryColor: '#EAB308', secondaryColor: '#FEF9C3', accentColor: '#854D0E' },
  { id: 'pet_41', nameZh: '孔雀', nameMs: 'Merak Diraja', element: 'COSMIC', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#0E7490' },
  { id: 'pet_42', nameZh: '天鹅', nameMs: 'Angsa Berlian', element: 'LIGHT', primaryColor: '#38BDF8', secondaryColor: '#E0F2FE', accentColor: '#0369A1' },
  { id: 'pet_43', nameZh: '鹦鹉', nameMs: 'Nuri Pelangi', element: 'FIRE', primaryColor: '#F97316', secondaryColor: '#FFEDD5', accentColor: '#9A3412' },
  { id: 'pet_44', nameZh: '雪豹', nameMs: 'Harimau Bintang Salji', element: 'COSMIC', primaryColor: '#6366F1', secondaryColor: '#E0E7FF', accentColor: '#3730A3' },
  { id: 'pet_45', nameZh: '麒麟', nameMs: 'Qilin Kayangan', element: 'LIGHT', primaryColor: '#F59E0B', secondaryColor: '#FEF3C7', accentColor: '#92400E' },
  { id: 'pet_46', nameZh: '小火龙', nameMs: 'Naga Api', element: 'FIRE', primaryColor: '#EF4444', secondaryColor: '#FEE2E2', accentColor: '#991B1B' },
  { id: 'pet_47', nameZh: '冰晶龙', nameMs: 'Naga Ais Kristal', element: 'WATER', primaryColor: '#38BDF8', secondaryColor: '#E0F2FE', accentColor: '#0284C7' },
  { id: 'pet_48', nameZh: '森林灵鹿', nameMs: 'Rusa Rohani Hutan', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#047857' },
  { id: 'pet_49', nameZh: '星云猫', nameMs: 'Kucing Nebula', element: 'COSMIC', primaryColor: '#A855F7', secondaryColor: '#F3E8FF', accentColor: '#6B21A8' },
  { id: 'pet_50', nameZh: '闪电狼', nameMs: 'Serigala Halilintar', element: 'LIGHT', primaryColor: '#FACC15', secondaryColor: '#FEF9C3', accentColor: '#A16207' },
  { id: 'pet_51', nameZh: '珊瑚海马', nameMs: 'Kuda Laut Karang', element: 'WATER', primaryColor: '#06B6D4', secondaryColor: '#CFFAFE', accentColor: '#0E7490' },
  { id: 'pet_52', nameZh: '翡翠灵狐', nameMs: 'Rubah Zamrud', element: 'NATURE', primaryColor: '#34D399', secondaryColor: '#D1FAE5', accentColor: '#059669' },
  { id: 'pet_53', nameZh: '玄武神龟', nameMs: 'Kura-Kura Legenda', element: 'EARTH', primaryColor: '#14B8A6', secondaryColor: '#CCFBF1', accentColor: '#0F766E' },
  { id: 'pet_54', nameZh: '白虎战神', nameMs: 'Harimau Putih Sakti', element: 'LIGHT', primaryColor: '#94A3B8', secondaryColor: '#F8FAFC', accentColor: '#334155' },
  { id: 'pet_55', nameZh: '朱雀神鸟', nameMs: 'Burung Vermilion', element: 'FIRE', primaryColor: '#F43F5E', secondaryColor: '#FFE4E6', accentColor: '#BE123C' },
  { id: 'pet_56', nameZh: '青龙圣兽', nameMs: 'Naga Biru Timur', element: 'NATURE', primaryColor: '#10B981', secondaryColor: '#D1FAE5', accentColor: '#047857' },
  { id: 'pet_57', nameZh: '柯基犬', nameMs: 'Corgi Diraja', element: 'EARTH', primaryColor: '#F97316', secondaryColor: '#FFEDD5', accentColor: '#C2410C' },
  { id: 'pet_58', nameZh: '萨摩耶', nameMs: 'Samoyed Senyum', element: 'LIGHT', primaryColor: '#38BDF8', secondaryColor: '#F0F9FF', accentColor: '#0284C7' },
  { id: 'pet_59', nameZh: '小羊肖恩', nameMs: 'Kambing Bintang', element: 'NATURE', primaryColor: '#84CC16', secondaryColor: '#ECFCCB', accentColor: '#3F6212' },
  { id: 'pet_60', nameZh: '蜜袋鼯', nameMs: 'Sugar Glider', element: 'COSMIC', primaryColor: '#818CF8', secondaryColor: '#E0E7FF', accentColor: '#4338CA' },
  { id: 'pet_61', nameZh: '水豚卡皮巴拉', nameMs: 'Capybara Tenang', element: 'EARTH', primaryColor: '#D97706', secondaryColor: '#FEF3C7', accentColor: '#92400E' },
  { id: 'pet_62', nameZh: '美西螈六角恐龙', nameMs: 'Axolotl Merah Jambu', element: 'WATER', primaryColor: '#F472B6', secondaryColor: '#FCE7F3', accentColor: '#DB2777' },
  { id: 'pet_63', nameZh: '天马珀伽索斯', nameMs: 'Pegasus Kayangan', element: 'LIGHT', primaryColor: '#F59E0B', secondaryColor: '#FEF9C3', accentColor: '#B45309' },
];

export const PET_CATALOG_63: PetSpeciesItem[] = RAW_63_PET_SPECIES.map((p) => {
  const folder = `${p.nameZh}十阶段图片`;
  return {
    ...p,
    name: p.nameZh,
    nameBm: p.nameMs,
    folder,
    folderName: folder,
  };
});

// Backward-compatible alias so any import of PET_CATALOG_45 automatically receives all 63 pets
export const PET_CATALOG_45: PetSpeciesItem[] = PET_CATALOG_63;

let cachedManifestPets: PetSpeciesItem[] | null = null;

/**
 * Loads /pets/pets_manifest.json at runtime to ensure all 63 species & folders stay synchronized.
 */
export function usePetsManifest(): PetSpeciesItem[] {
  const [pets, setPets] = React.useState<PetSpeciesItem[]>(cachedManifestPets || PET_CATALOG_63);

  React.useEffect(() => {
    if (cachedManifestPets) return;
    let mounted = true;
    fetch('/pets/pets_manifest.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!mounted || !data || !Array.isArray(data.pets) || data.pets.length === 0) return;
        const normalized: PetSpeciesItem[] = data.pets.map((item: any, idx: number) => {
          const fallback = PET_CATALOG_63[idx % PET_CATALOG_63.length];
          const folder =
            item.folder ||
            item.folderName ||
            `${item.nameZh || item.name || fallback.nameZh}十阶段图片`;
          return {
            id: item.id || fallback.id,
            name: item.name || item.nameZh || fallback.nameZh,
            nameZh: item.nameZh || item.name || fallback.nameZh,
            nameMs: item.nameMs || item.nameBm || fallback.nameMs,
            nameBm: item.nameBm || item.nameMs || fallback.nameBm,
            folder,
            folderName: folder,
            element: item.element || fallback.element,
            primaryColor: item.primaryColor || fallback.primaryColor,
            secondaryColor: item.secondaryColor || fallback.secondaryColor,
            accentColor: item.accentColor || fallback.accentColor,
          };
        });
        cachedManifestPets = normalized;
        setPets(normalized);
      })
      .catch(() => {
        // Fallback to built-in 63 catalog
      });
    return () => {
      mounted = false;
    };
  }, []);

  return pets;
}

export function getPetSpeciesById(petId?: string | null, fallbackKey: string = 'default'): PetSpeciesItem {
  const catalog = cachedManifestPets || PET_CATALOG_63;
  if (petId) {
    const found = catalog.find(
      (p) => p.id === petId || p.nameZh === petId || p.folder === petId || p.folderName === petId
    );
    if (found) return found;
  }
  let hash = 0;
  const str = String(fallbackKey || 'murid');
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return catalog[hash % catalog.length];
}

// ============================================================================
// 3. 10-STAGE EVOLUTION CALCULATOR & STAGE METADATA (80 POINTS STARTS AT Lv.1)
// ============================================================================
export interface EvolutionStageMeta {
  stage: number; // 1..10
  minScore: number;
  maxScore: number | null;
  titleZh: string;
  titleMs: string;
  titleBm: string;
  badgeColor: string;
  isLowEnergy: boolean; // True when score < 80
  isDormantEgg: boolean; // Alias for isLowEnergy (< 80)
  isCrownMax: boolean;
  nextStageScore: number | null;
  nextStageAt: number | null;
}

const RAW_EVOLUTION_STAGE_TABLE: Array<
  Omit<EvolutionStageMeta, 'titleBm' | 'nextStageAt' | 'isLowEnergy' | 'isDormantEgg'>
> = [
  {
    stage: 1,
    minScore: 80,
    maxScore: 84,
    titleZh: 'Lv.1 · 破壳初生期',
    titleMs: 'Lv.1 · Anak Haiwan Baru Menetas',
    badgeColor: 'bg-sky-950/85 text-sky-300 border-sky-500/60',
    isCrownMax: false,
    nextStageScore: 85,
  },
  {
    stage: 2,
    minScore: 85,
    maxScore: 89,
    titleZh: 'Lv.2 · 活力幼崽期',
    titleMs: 'Lv.2 · Anak Haiwan Cergas',
    badgeColor: 'bg-teal-950/85 text-teal-300 border-teal-500/60',
    isCrownMax: false,
    nextStageScore: 90,
  },
  {
    stage: 3,
    minScore: 90,
    maxScore: 94,
    titleZh: 'Lv.3 · 快乐成长期',
    titleMs: 'Lv.3 · Tumbesaran Ceria',
    badgeColor: 'bg-emerald-950/85 text-emerald-300 border-emerald-500/60',
    isCrownMax: false,
    nextStageScore: 95,
  },
  {
    stage: 4,
    minScore: 95,
    maxScore: 99,
    titleZh: 'Lv.4 · 勤学探索期',
    titleMs: 'Lv.4 · Peneroka Rajin',
    badgeColor: 'bg-green-950/85 text-green-300 border-green-500/60',
    isCrownMax: false,
    nextStageScore: 100,
  },
  {
    stage: 5,
    minScore: 100,
    maxScore: 104,
    titleZh: 'Lv.5 · 进阶小能手',
    titleMs: 'Lv.5 · Wira Muda Sahsiah',
    badgeColor: 'bg-cyan-950/85 text-cyan-300 border-cyan-500/60',
    isCrownMax: false,
    nextStageScore: 105,
  },
  {
    stage: 6,
    minScore: 105,
    maxScore: 109,
    titleZh: 'Lv.6 · 闪耀之星期',
    titleMs: 'Lv.6 · Bintang Bersinar',
    badgeColor: 'bg-indigo-950/85 text-indigo-300 border-indigo-500/60',
    isCrownMax: false,
    nextStageScore: 110,
  },
  {
    stage: 7,
    minScore: 110,
    maxScore: 114,
    titleZh: 'Lv.7 · 卓越卫士期',
    titleMs: 'Lv.7 · Penjaga Cemerlang',
    badgeColor: 'bg-violet-950/85 text-violet-300 border-violet-500/60',
    isCrownMax: false,
    nextStageScore: 115,
  },
  {
    stage: 8,
    minScore: 115,
    maxScore: 119,
    titleZh: 'Lv.8 · 荣耀领航期',
    titleMs: 'Lv.8 · Peneraju Gemilang',
    badgeColor: 'bg-purple-950/85 text-purple-300 border-purple-500/60',
    isCrownMax: false,
    nextStageScore: 120,
  },
  {
    stage: 9,
    minScore: 120,
    maxScore: 129,
    titleZh: 'Lv.9 · 传奇守护兽',
    titleMs: 'Lv.9 · Penjaga Legenda',
    badgeColor: 'bg-fuchsia-950/85 text-fuchsia-300 border-fuchsia-500/60',
    isCrownMax: false,
    nextStageScore: 130,
  },
  {
    stage: 10,
    minScore: 130,
    maxScore: null,
    titleZh: 'Lv.10 · 终极皇冠完全体',
    titleMs: 'Lv.10 · Bentuk Mahkota Lengkap',
    badgeColor: 'bg-amber-950/90 text-amber-300 border-amber-400/80',
    isCrownMax: true,
    nextStageScore: null,
  },
];

export const EVOLUTION_STAGE_TABLE: EvolutionStageMeta[] = RAW_EVOLUTION_STAGE_TABLE.map((s) => ({
  ...s,
  titleBm: s.titleMs,
  nextStageAt: s.nextStageScore,
  isLowEnergy: false,
  isDormantEgg: false,
}));

export function resolveEvolutionStage(skorEvolusi: number): EvolutionStageMeta {
  const s = Number.isFinite(skorEvolusi) ? skorEvolusi : 80;
  if (s < 80) {
    return {
      ...EVOLUTION_STAGE_TABLE[0],
      titleZh: 'Lv.1 · 破壳初生期（能量不足）',
      titleMs: 'Lv.1 · Tenaga Rendah (Perlu ≥80)',
      titleBm: 'Lv.1 · Tenaga Rendah (Perlu ≥80)',
      badgeColor: 'bg-rose-950/90 text-rose-300 border-rose-500/70',
      isLowEnergy: true,
      isDormantEgg: true,
      nextStageScore: 80,
      nextStageAt: 80,
    };
  }
  if (s <= 84) return EVOLUTION_STAGE_TABLE[0]; // Stage 1 (80-84)
  if (s <= 89) return EVOLUTION_STAGE_TABLE[1]; // Stage 2 (85-89)
  if (s <= 94) return EVOLUTION_STAGE_TABLE[2]; // Stage 3 (90-94)
  if (s <= 99) return EVOLUTION_STAGE_TABLE[3]; // Stage 4 (95-99)
  if (s <= 104) return EVOLUTION_STAGE_TABLE[4]; // Stage 5 (100-104)
  if (s <= 109) return EVOLUTION_STAGE_TABLE[5]; // Stage 6 (105-109)
  if (s <= 114) return EVOLUTION_STAGE_TABLE[6]; // Stage 7 (110-114)
  if (s <= 119) return EVOLUTION_STAGE_TABLE[7]; // Stage 8 (115-119)
  if (s <= 129) return EVOLUTION_STAGE_TABLE[8]; // Stage 9 (120-129)
  return EVOLUTION_STAGE_TABLE[9]; // Stage 10 (>= 130)
}

export function getPetImageUrl(pet: PetSpeciesItem, stage: number): string {
  const safeStage = Math.max(1, Math.min(10, Math.round(stage)));
  const folder = pet.folder || pet.folderName || `${pet.nameZh}十阶段图片`;
  return `/pets/${folder}/${safeStage}.webp`;
}

export function getPetStage1FallbackUrl(pet: PetSpeciesItem): string {
  const folder = pet.folder || pet.folderName || `${pet.nameZh}十阶段图片`;
  return `/pets/${folder}/1.webp`;
}

// ============================================================================
// 4. FIVE PET INTERACTIONS (喂养1币[1块食物喂3次], 握手1币, 逗它2币, 讲话2币[含4句暖心语音], 玩耍3币[弹力皮球])
// ============================================================================
export const PET_TALK_ENCOURAGEMENTS: Array<{ zh: string; ms: string }> = [
  {
    zh: '“你好！”',
    ms: '“Hai! Selamat sejahtera sahabatku!”',
  },
  {
    zh: '“要努力读书哦！”',
    ms: '“Belajar rajin-rajin ya! Ilmu pelita hidup!”',
  },
  {
    zh: '“要做个好孩子哦！”',
    ms: '“Jadi anak yang baik dan berakhlak mulia ya!”',
  },
  {
    zh: '“要听妈妈话哦！”',
    ms: '“Dengar nasihat ibu dan guru selalu ya!”',
  },
];

export type PetFoodId = 'MEAT' | 'BROCCOLI' | 'BANANA' | 'APPLE';

export interface PetFoodPropMeta {
  id: PetFoodId;
  nameZh: string;
  nameMs: string;
  emoji: string;
  accentColor: string;
}

export const PET_FOOD_PROPS_4: PetFoodPropMeta[] = [
  {
    id: 'MEAT',
    nameZh: '厚切烤肉排',
    nameMs: 'Stik Daging Panggang',
    emoji: '🥩',
    accentColor: '#EF4444',
  },
  {
    id: 'BROCCOLI',
    nameZh: '翠绿西兰花',
    nameMs: 'Brokoli Segar',
    emoji: '🥦',
    accentColor: '#10B981',
  },
  {
    id: 'BANANA',
    nameZh: '香甜黄金蕉',
    nameMs: 'Pisang Emas Manis',
    emoji: '🍌',
    accentColor: '#F59E0B',
  },
  {
    id: 'APPLE',
    nameZh: '红富士苹果',
    nameMs: 'Epal Merah Segar',
    emoji: '🍎',
    accentColor: '#F43F5E',
  },
];

const RAW_PET_INTERACTIONS_5: Array<Omit<PetInteractionMeta, 'id' | 'labelBm' | 'coinCost'>> = [
  {
    type: 'FEED',
    labelZh: '喂养萌宠',
    labelMs: 'Beri Makan',
    costCoins: 1,
    emoji: '🍖',
    animationClass: 'pet-3d-interact-feed',
    speechBubbles: [
      {
        zh: '美食来啦！请点击我 3 次，一口一口喂我吃完吧！（3/3）😋',
        ms: 'Makanan sudah tiba! Sila klik saya 3 kali untuk menyuap makanan ini!',
      },
    ],
  },
  {
    type: 'HANDSHAKE',
    labelZh: '亲密握手',
    labelMs: 'Salam',
    costCoins: 1,
    emoji: '🤝',
    animationClass: 'pet-3d-interact-handshake',
    speechBubbles: [
      {
        zh: '握握手、击个掌！你是我最温暖最骄傲的好朋友！🤝💖',
        ms: 'Salam sahabat! Awak ialah rakan terbaik yang sentiasa berdisiplin!',
      },
      {
        zh: '温暖小手握一握！今天也要礼貌待人、互助友爱哦！✨',
        ms: 'Kita sahabat sejati! Sikap suka membantu rakan amat membanggakan!',
      },
    ],
  },
  {
    type: 'TEASE',
    labelZh: '开心逗它',
    labelMs: 'Usik / Geletek',
    costCoins: 2,
    emoji: '🪶',
    animationClass: 'pet-3d-interact-tease',
    speechBubbles: [
      {
        zh: '哈哈哈好痒呀！彩色羽毛扫得我笑不停，转个快乐圈圈！😆🪶',
        ms: 'Hahaha geli hati! Bulu warna-warni ini menceriakan hari saya!',
      },
      {
        zh: '嘻嘻好开心呀！看到你的笑容，家里都充满阳光正能量！🎶',
        ms: 'Gembira bersama! Teruskan keyakinan diri dan fikiran positif!',
      },
    ],
  },
  {
    type: 'TALK',
    labelZh: '心灵讲话',
    labelMs: 'Berbual',
    costCoins: 2,
    emoji: '💬',
    animationClass: 'pet-3d-interact-talk',
    speechBubbles: PET_TALK_ENCOURAGEMENTS,
  },
  {
    type: 'PLAY',
    labelZh: '欢乐玩耍',
    labelMs: 'Bermain',
    costCoins: 3,
    emoji: '⚽',
    animationClass: 'pet-3d-interact-play',
    speechBubbles: [
      {
        zh: '太好玩啦！追着彩色弹力皮球跑跳顶球，心情值爆表 +100%！⚽🎉',
        ms: 'Seronoknya bermain bola! Terima kasih kerana bermain bersama saya!',
      },
      {
        zh: '好耶！顶球大跳跃！努力赚取爱心币，我们一起向 Lv.10 皇冠冲刺！👑✨',
        ms: 'Lompatan bola kegembiraan! Teruskan kecemerlangan sahsiah anda!',
      },
    ],
  },
];

export const PET_INTERACTIONS_5: PetInteractionMeta[] = RAW_PET_INTERACTIONS_5.map((i) => ({
  ...i,
  id: i.type,
  labelBm: i.labelMs,
  coinCost: i.costCoins,
}));

// ============================================================================
// 5. COMPACT COZY HOME PET CARD AVATAR (Grid Thumbnail Display)
// Warm sunlit wooden floor mini-scene + real 3D .webp pet with realistic floor shadow
// ============================================================================
export const PetStageAvatar: React.FC<{
  pet?: PetSpeciesItem;
  petId?: string;
  skorEvolusi: number;
  size?: 'sm' | 'md' | 'lg' | 'xl' | string;
  sizeClass?: string;
  activeAnimation?: string;
  animationClass?: string;
  showStageBadge?: boolean;
}> = ({
  pet,
  petId,
  skorEvolusi,
  size,
  sizeClass,
  activeAnimation = '',
  animationClass = '',
  showStageBadge = true,
}) => {
  const resolvedPet = React.useMemo(
    () => pet || getPetSpeciesById(petId),
    [pet, petId]
  );
  const resolvedSizeClass =
    sizeClass ||
    (size === 'sm'
      ? 'w-14 h-14'
      : size === 'md'
      ? 'w-24 h-24'
      : size === 'lg'
      ? 'w-32 h-32'
      : size === 'xl'
      ? 'w-48 h-48'
      : 'w-24 h-24');
  const resolvedAnim = animationClass || activeAnimation;
  const stageMeta = resolveEvolutionStage(skorEvolusi);
  const imgUrl = getPetImageUrl(resolvedPet, stageMeta.stage);
  const fallbackUrl = getPetStage1FallbackUrl(resolvedPet);

  return (
    <div
      className={`relative inline-flex flex-col items-center justify-center select-none rounded-2xl overflow-visible ${resolvedSizeClass} ${resolvedAnim}`}
    >
      {/* Warm Cozy Home Mini Room Backdrop (Sunlit Cream Wall + Honey Oak Wooden Floor) */}
      <div className="absolute inset-0.5 rounded-2xl overflow-hidden pointer-events-none border border-amber-500/35 shadow-inner">
        {/* Warm Wall & Sunlight */}
        <div
          className="w-full h-[64%]"
          style={{
            background: stageMeta.isLowEnergy
              ? 'linear-gradient(180deg, #334155 0%, #1e293b 100%)'
              : 'linear-gradient(180deg, #FFFDF5 0%, #FEF3C7 100%)',
          }}
        />
        {/* Wooden Floor */}
        <div
          className="w-full h-[36%] border-t"
          style={{
            borderColor: stageMeta.isLowEnergy ? '#475569' : '#D97706',
            background: stageMeta.isLowEnergy
              ? 'linear-gradient(180deg, #1e293b 0%, #0f172a 100%)'
              : 'linear-gradient(180deg, #D97706 0%, #B45309 100%)',
          }}
        />
      </div>

      {/* Floor Contact Oval Shadow */}
      <div className="absolute bottom-2 w-[66%] h-[14%] rounded-[100%] bg-amber-950/45 blur-[2px] pointer-events-none" />

      {/* Real High-Res Transparent 3D .webp Pet Illustration */}
      <img
        src={imgUrl}
        alt={`${resolvedPet.nameZh} (${resolvedPet.nameMs}) Lv.${stageMeta.stage}`}
        onError={(e) => {
          if (e.currentTarget.src !== window.location.origin + fallbackUrl) {
            e.currentTarget.src = fallbackUrl;
          }
        }}
        className={`relative z-10 w-[88%] h-[88%] object-contain transition-transform duration-300 ${
          stageMeta.isLowEnergy ? 'grayscale-[35%] opacity-80' : 'group-hover:scale-108'
        }`}
        style={{
          filter: 'drop-shadow(0 8px 10px rgba(0, 0, 0, 0.42))',
        }}
      />

      {/* Stage Corner Indicator */}
      {showStageBadge && (
        <span
          className={`absolute -bottom-1.5 z-20 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border shadow ${stageMeta.badgeColor}`}
        >
          {stageMeta.isCrownMax
            ? '👑 Lv.10 皇冠'
            : stageMeta.isLowEnergy
            ? '⚡ Lv.1 能量不足'
            : `Lv.${stageMeta.stage}`}
        </span>
      )}
    </div>
  );
};

// ============================================================================
// 6. VECTOR FOOD PROP ARTWORK (厚切烤肉排, 西兰花, 香蕉, 苹果)
// ============================================================================
const FoodPropIllustration: React.FC<{ foodId: PetFoodId; bitesLeft: number }> = ({
  foodId,
  bitesLeft,
}) => {
  // Shrinks with each bite: 3/3 -> scale 1.0, 2/3 -> scale 0.76, 1/3 -> scale 0.52
  const scale = bitesLeft === 3 ? 1 : bitesLeft === 2 ? 0.76 : 0.52;

  return (
    <div
      className="relative inline-flex items-center justify-center transition-all duration-300"
      style={{ transform: `scale(${scale})` }}
    >
      {foodId === 'MEAT' && (
        <svg viewBox="0 0 120 90" className="w-20 h-16 drop-shadow-lg">
          {/* Bone handle */}
          <path
            d="M 14 42 C 6 34, 14 22, 24 30 L 38 40 L 24 52 C 14 60, 6 48, 14 42 Z"
            fill="#FFFBEB"
            stroke="#D97706"
            strokeWidth="2.5"
          />
          {/* Thick Roast Steak Body */}
          <ellipse
            cx="72"
            cy="46"
            rx="38"
            ry="26"
            fill="#B91C1C"
            stroke="#7F1D1D"
            strokeWidth="3"
          />
          <ellipse cx="72" cy="42" rx="34" ry="22" fill="#EF4444" />
          {/* Grill Marks & Marbling */}
          <ellipse cx="78" cy="40" rx="12" ry="8" fill="#FCA5A5" />
          <circle cx="78" cy="40" r="5" fill="#FFFBEB" />
          <path
            d="M 52 32 L 62 52 M 66 28 L 76 54 M 82 30 L 90 50"
            stroke="#7F1D1D"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.65"
          />
          {/* Bite marks when bitesLeft < 3 */}
          {bitesLeft < 3 && <circle cx="104" cy="42" r="12" fill="#FFFBEB" opacity="0.9" />}
          {bitesLeft === 1 && <circle cx="94" cy="28" r="13" fill="#FFFBEB" opacity="0.9" />}
        </svg>
      )}

      {foodId === 'BROCCOLI' && (
        <svg viewBox="0 0 110 100" className="w-20 h-16 drop-shadow-lg">
          {/* Stalk */}
          <path
            d="M 44 54 L 40 86 C 46 92, 64 92, 70 86 L 66 54 Z"
            fill="#86EFAC"
            stroke="#15803D"
            strokeWidth="2.5"
          />
          {/* Lush Green Florets */}
          <circle cx="36" cy="44" r="20" fill="#16A34A" stroke="#14532D" strokeWidth="2.5" />
          <circle cx="74" cy="44" r="20" fill="#16A34A" stroke="#14532D" strokeWidth="2.5" />
          <circle cx="55" cy="32" r="24" fill="#22C55E" stroke="#14532D" strokeWidth="2.5" />
          <circle cx="48" cy="26" r="7" fill="#86EFAC" opacity="0.7" />
        </svg>
      )}

      {foodId === 'BANANA' && (
        <svg viewBox="0 0 110 95" className="w-20 h-16 drop-shadow-lg">
          <path
            d="M 22 64 C 42 82, 84 70, 94 26 C 96 18, 88 14, 84 20 C 72 52, 44 62, 26 50 C 20 46, 16 56, 22 64 Z"
            fill="#FACC15"
            stroke="#CA8A04"
            strokeWidth="3"
          />
          <path
            d="M 30 58 C 48 68, 74 58, 86 28"
            fill="none"
            stroke="#FEF08A"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </svg>
      )}

      {foodId === 'APPLE' && (
        <svg viewBox="0 0 105 100" className="w-20 h-16 drop-shadow-lg">
          {/* Stem & Leaf */}
          <path d="M 52 24 Q 54 10 62 8" fill="none" stroke="#78350F" strokeWidth="4" strokeLinecap="round" />
          <path d="M 56 16 C 68 8, 80 16, 66 24 C 58 26, 56 20, 56 16 Z" fill="#22C55E" />
          {/* Glossy Red Apple */}
          <path
            d="M 52 26 C 34 20, 18 34, 20 56 C 22 78, 38 90, 52 86 C 66 90, 82 78, 84 56 C 86 34, 70 20, 52 26 Z"
            fill="#F43F5E"
            stroke="#BE123C"
            strokeWidth="3"
          />
          <ellipse cx="36" cy="44" rx="7" ry="13" transform="rotate(-18 36 44)" fill="#FFE4E6" opacity="0.65" />
        </svg>
      )}
    </div>
  );
};

// ============================================================================
// 7. COZY HOME LIVING ROOM INTERACTIVE PET SCENE + IDLE LIFE LOOP + 5 PROPS
// - Multi-layer vector Cozy Home Living Room (Perspective Wooden Floor, Sunlit Window,
//   Left Sleeping Cushion, Bookshelf & Potted Plant, Right Water Bowl & Food Bowl)
// - Idle Autonomous Life Loop every 6-10s:
//   1. STROLLING (walks left/right with scaleX horizontal flip & stepping bob)
//   2. SLEEPING (walks to left cushion, lies down breathing gently, floating Zzz...)
//   3. DRINKING (walks to right water bowl, dips head to drink, water ripples & droplets)
// - 5 Concrete Prop-Driven Interactions:
//   1. FEED: 4 foods (肉块/西兰花/香蕉/苹果), 1 food = 3 bites (3/3 -> 2/3 -> 1/3 -> 吃完欢呼)
//   2. HANDSHAKE: 3D warm hand extends from right, paw clasp, golden aura + hearts
//   3. TEASE: Colorful feather wand sweeps over head/cheeks, head tilt + spin + laugh
//   4. TALK: Center stage warm speech bubble + window.speechSynthesis Chinese voice
//      (“你好！”、“要努力读书哦！”、“要做个好孩子哦！”、“要听妈妈话哦！”)
//   5. PLAY: Colorful bouncy ball bounces & rolls on floor, pet chases & headers ball
// ============================================================================
export type PetIdleLifeState = 'STROLLING' | 'SLEEPING' | 'DRINKING';

export const Pet3DPedestalShowcase: React.FC<{
  pet?: PetSpeciesItem;
  petId?: string;
  skorEvolusi: number;
  isHatched?: boolean;
  hatchClicks?: number;
  onEggTap?: (nextClicks: number) => void;
  onHatchComplete?: () => void;
  activeInteractionType?: PetInteractionType | null;
  interactionTriggerKey?: number;
  onPetClick?: () => void;
  onSpeechUpdate?: (bubble: { zh: string; bm: string }) => void;
}> = ({
  pet,
  petId,
  skorEvolusi,
  isHatched = true,
  hatchClicks = 0,
  onEggTap,
  onHatchComplete,
  activeInteractionType = null,
  interactionTriggerKey = 0,
  onPetClick,
  onSpeechUpdate,
}) => {
  const resolvedPet = React.useMemo(
    () => pet || getPetSpeciesById(petId),
    [pet, petId]
  );
  const stageMeta = resolveEvolutionStage(skorEvolusi);
  const imgUrl = getPetImageUrl(resolvedPet, stageMeta.stage);
  const fallbackUrl = getPetStage1FallbackUrl(resolvedPet);

  // 3-Tap Egg Hatching State (synced with Firestore hatchClicks)
  const [eggTapCount, setEggTapCount] = React.useState<number>(
    isHatched ? 3 : Math.min(3, Math.max(0, Number(hatchClicks || 0)))
  );
  const [isEggShaking, setIsEggShaking] = React.useState<boolean>(false);
  const [showHatchFlash, setShowHatchFlash] = React.useState<boolean>(false);

  // Autonomous Idle Life State Machine (STROLLING / SLEEPING / DRINKING)
  const [idleState, setIdleState] = React.useState<PetIdleLifeState>('STROLLING');
  const [strollOffsetPct, setStrollOffsetPct] = React.useState<number>(0); // -22% (left) to +22% (right)
  const [facingDir, setFacingDir] = React.useState<1 | -1>(1); // 1 = normal, -1 = flipped horizontally

  // Active Prop Interaction State
  const [currentPropMode, setCurrentPropMode] = React.useState<PetInteractionType | 'TAP' | null>(
    null
  );

  // 3-Bite Feeding State (1 food = 3 clicks on pet: 3/3 -> 2/3 -> 1/3 -> 0)
  const [selectedFoodId, setSelectedFoodId] = React.useState<PetFoodId>('MEAT');
  const [feedBitesLeft, setFeedBitesLeft] = React.useState<number>(0);
  const [isFlyingBite, setIsFlyingBite] = React.useState<boolean>(false);
  const [isPetChewing, setIsPetChewing] = React.useState<boolean>(false);

  // Talk Encouragement Cycling Index & Live Stage Speech Bubble
  const talkIndexRef = React.useRef<number>(0);
  const [stageSpeech, setStageSpeech] = React.useState<{ zh: string; ms: string } | null>(null);

  // Particle Burst Overlay
  const [particles, setParticles] = React.useState<
    Array<{ id: number; glyph: string; dx: number; dy: number }>
  >([]);

  // Sync egg taps with Firestore hatchClicks or reset when switching to an unhatched pet
  React.useEffect(() => {
    if (!isHatched) {
      setEggTapCount(Math.min(3, Math.max(0, Number(hatchClicks || 0))));
      setFeedBitesLeft(0);
      setCurrentPropMode(null);
    } else {
      setEggTapCount(3);
    }
  }, [isHatched, hatchClicks, resolvedPet.id]);

  const spawnParticles = React.useCallback(
    (mode: PetInteractionType | 'TAP' | 'HATCH' | 'BITE') => {
      const glyphs =
        mode === 'FEED' || mode === 'BITE'
          ? ['💖', '😋', '✨', '🌟', '💛']
          : mode === 'HANDSHAKE'
          ? ['💖', '🤝', '✨', '💛', '💫']
          : mode === 'TEASE'
          ? ['😆', '🪶', '🎵', '💖', '✨']
          : mode === 'TALK'
          ? ['💬', '💖', '✨', '🌟', '🎶']
          : mode === 'PLAY'
          ? ['⚽', '🎉', '⭐', '💖', '✨']
          : ['💖', '⭐', '✨', '🌟', '💫'];

      const burst = Array.from({ length: 12 }).map((_, i) => {
        const angle = (Math.PI * 2 * i) / 12 + (Math.random() * 0.3 - 0.15);
        const distance = 62 + Math.random() * 55;
        return {
          id: Date.now() + i,
          glyph: glyphs[i % glyphs.length],
          dx: Math.round(Math.cos(angle) * distance),
          dy: Math.round(Math.sin(angle) * distance - 20),
        };
      });
      setParticles(burst);
      setTimeout(() => {
        setParticles([]);
      }, 1100);
    },
    []
  );

  // ============================================================================
  // AUTONOMOUS IDLE LIFE LOOP (Every 6–10 seconds when no prop interaction is active)
  // ============================================================================
  const isInteractingNow = Boolean(currentPropMode || feedBitesLeft > 0);

  React.useEffect(() => {
    if (!isHatched || stageMeta.isLowEnergy || isInteractingNow) return;

    const cycleStates: PetIdleLifeState[] = ['STROLLING', 'SLEEPING', 'DRINKING'];
    let timeoutId: number;

    const scheduleNextIdleSwitch = () => {
      const nextDelayMs = 6500 + Math.floor(Math.random() * 3200); // 6.5s - 9.7s
      timeoutId = window.setTimeout(() => {
        setIdleState((prev) => {
          const others = cycleStates.filter((s) => s !== prev);
          const picked = others[Math.floor(Math.random() * others.length)];
          if (picked === 'SLEEPING') {
            // Walk to left sleeping cushion (-28%)
            setFacingDir(-1);
            setStrollOffsetPct(-28);
          } else if (picked === 'DRINKING') {
            // Walk to right water bowl (+26%)
            setFacingDir(1);
            setStrollOffsetPct(26);
            playWaterDrinkSfx();
          } else {
            setFacingDir(1);
            setStrollOffsetPct(0);
          }
          return picked;
        });
        scheduleNextIdleSwitch();
      }, nextDelayMs);
    };

    scheduleNextIdleSwitch();
    return () => clearTimeout(timeoutId);
  }, [isHatched, stageMeta.isLowEnergy, isInteractingNow]);

  // Smooth Strolling Patrol Loop when idleState === 'STROLLING'
  React.useEffect(() => {
    if (!isHatched || stageMeta.isLowEnergy || isInteractingNow || idleState !== 'STROLLING') {
      return;
    }
    const waypoints = [-20, -6, 12, 22, 6, -14, 0];
    let wpIdx = 0;

    const interval = window.setInterval(() => {
      const targetX = waypoints[wpIdx % waypoints.length];
      wpIdx += 1;
      setStrollOffsetPct((prevX) => {
        setFacingDir(targetX >= prevX ? 1 : -1);
        return targetX;
      });
    }, 2100);

    return () => clearInterval(interval);
  }, [isHatched, stageMeta.isLowEnergy, isInteractingNow, idleState]);

  // ============================================================================
  // TRIGGER PROP INTERACTIONS WHEN USER CLICKS ONE OF THE 5 BUTTONS
  // ============================================================================
  React.useEffect(() => {
    if (!activeInteractionType || !interactionTriggerKey) return;

    // Pause idle state and bring pet to center of living room facing student
    setStrollOffsetPct(0);
    setFacingDir(1);

    if (activeInteractionType === 'FEED') {
      // Spawn 1 random or cycled food prop with 3 bites (3/3)
      const randomFood =
        PET_FOOD_PROPS_4[Math.floor(Math.random() * PET_FOOD_PROPS_4.length)];
      setSelectedFoodId(randomFood.id);
      setFeedBitesLeft(3);
      setCurrentPropMode('FEED');
      const msg = {
        zh: `🍽️ ${randomFood.emoji} ${randomFood.nameZh}来啦！请点击宠物 3 次喂它吃！（剩余 3/3）`,
        ms: `🍽️ ${randomFood.nameMs} sudah sedia! Klik haiwan peliharaan 3 kali untuk menyuapnya! (3/3)`,
      };
      setStageSpeech(msg);
      onSpeechUpdate?.({ zh: msg.zh, bm: msg.ms });
      spawnParticles('FEED');
      return;
    }

    // For non-FEED interactions, clear any unfinished food counter and run timed prop scene
    setFeedBitesLeft(0);
    setCurrentPropMode(activeInteractionType);
    spawnParticles(activeInteractionType);

    if (activeInteractionType === 'TALK') {
      const phrase =
        PET_TALK_ENCOURAGEMENTS[talkIndexRef.current % PET_TALK_ENCOURAGEMENTS.length];
      talkIndexRef.current += 1;
      setStageSpeech(phrase);
      onSpeechUpdate?.({ zh: phrase.zh, bm: phrase.ms });
      speakPetEncouragement(phrase.zh);
    } else if (activeInteractionType === 'HANDSHAKE') {
      const msg = {
        zh: '🤝 握握手、击个掌！金色温暖光环闪耀，我们是最好的伙伴！💖',
        ms: '🤝 Salam mesra! Kita sahabat sejati yang sentiasa berdisiplin!',
      };
      setStageSpeech(msg);
      onSpeechUpdate?.({ zh: msg.zh, bm: msg.ms });
    } else if (activeInteractionType === 'TEASE') {
      const msg = {
        zh: '🪶 哈哈哈好痒呀！彩色逗宠羽毛扫得我开心地原地转圈圈！😆',
        ms: '🪶 Hahaha geli hati! Seronoknya bermain bulu warna-warni!',
      };
      setStageSpeech(msg);
      onSpeechUpdate?.({ zh: msg.zh, bm: msg.ms });
    } else if (activeInteractionType === 'PLAY') {
      const msg = {
        zh: '⚽ 好耶！追着彩色弹力皮球奔跑顶球，心情值满分 +100%！🎉',
        ms: '⚽ Lompatan bola ceria! Mood gembira +100%!',
      };
      setStageSpeech(msg);
      onSpeechUpdate?.({ zh: msg.zh, bm: msg.ms });
    }

    const durationMs = activeInteractionType === 'PLAY' ? 4500 : 3600;
    const timer = window.setTimeout(() => {
      setCurrentPropMode(null);
    }, durationMs);
    return () => clearTimeout(timer);
  }, [activeInteractionType, interactionTriggerKey, spawnParticles]);

  // ============================================================================
  // HANDLE 3-TAP EGG HATCHING OR 3-BITE FEEDING ON PET CLICK
  // ============================================================================
  const handleEggTap = () => {
    ensureBgmStartedOnInteraction();
    if (showHatchFlash) return;
    const nextTap = Math.min(3, eggTapCount + 1);
    setEggTapCount(nextTap);
    setIsEggShaking(true);
    setTimeout(() => setIsEggShaking(false), 460);

    // Immediately persist tap 1, 2, or 3 to Firestore
    onEggTap?.(nextTap);

    if (nextTap < 3) {
      playEggTapSfx(nextTap);
      spawnParticles('TAP');
    } else {
      playEggTapSfx(3);
      setTimeout(() => {
        playEggHatchFanfareSfx();
      }, 140);
      setShowHatchFlash(true);
      spawnParticles('HATCH');
      onHatchComplete?.();
      setTimeout(() => {
        setShowHatchFlash(false);
      }, 950);
    }
  };

  const handleFeedBiteClick = () => {
    if (feedBitesLeft <= 0 || isFlyingBite) return;
    ensureBgmStartedOnInteraction();
    const nextBites = feedBitesLeft - 1;
    const foodMeta =
      PET_FOOD_PROPS_4.find((f) => f.id === selectedFoodId) || PET_FOOD_PROPS_4[0];

    setIsFlyingBite(true);
    setIsPetChewing(true);
    playFeedBiteSfx(nextBites);
    spawnParticles('BITE');

    setTimeout(() => {
      setIsFlyingBite(false);
      setFeedBitesLeft(nextBites);
      if (nextBites > 0) {
        const msg = {
          zh: `😋 吧唧吧唧真香！继续点击宠物投喂 ${foodMeta.nameZh}（剩余 ${nextBites}/3）！`,
          ms: `😋 Sedapnya ${foodMeta.nameMs}! Klik lagi untuk menyuap (${nextBites}/3)!`,
        };
        setStageSpeech(msg);
        onSpeechUpdate?.({ zh: msg.zh, bm: msg.ms });
      } else {
        const msg = {
          zh: `🎉 哇！3 口 ${foodMeta.nameZh} 全部吃完啦！肚子饱饱好满足，谢谢你！💖`,
          ms: `🎉 Kenyang dan puas hati! Terima kasih kerana menyuap 3 kali sehingga habis!`,
        };
        setStageSpeech(msg);
        onSpeechUpdate?.({ zh: msg.zh, bm: msg.ms });
        setTimeout(() => {
          setCurrentPropMode(null);
        }, 1600);
      }
    }, 380);

    setTimeout(() => {
      setIsPetChewing(false);
    }, 780);
  };

  const handleHatchedPetTap = () => {
    ensureBgmStartedOnInteraction();
    // If currently in 3-bite feeding mode, each click feeds 1 bite!
    if (feedBitesLeft > 0) {
      handleFeedBiteClick();
      return;
    }
    playHandshakeSfx();
    setCurrentPropMode('TAP');
    spawnParticles('TAP');
    setTimeout(() => setCurrentPropMode(null), 950);
    onPetClick?.();
  };

  const currentFoodMeta =
    PET_FOOD_PROPS_4.find((f) => f.id === selectedFoodId) || PET_FOOD_PROPS_4[0];

  // Resolve horizontal X offset in the Cozy Living Room
  const effectiveOffsetPct = isInteractingNow
    ? currentPropMode === 'PLAY'
      ? 0 // Ball chase uses keyframe animation across the floor
      : 0
    : idleState === 'SLEEPING'
    ? -28
    : idleState === 'DRINKING'
    ? 26
    : strollOffsetPct;

  return (
    <div className="w-full flex flex-col items-center justify-center select-none">
      {/* Keyframes for Cozy Living Room Life Loop & 5 Concrete Prop Animations */}
      <style>{`
        @keyframes cozyPetStrollBob {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          25% { transform: translateY(-7px) rotate(-2deg); }
          50% { transform: translateY(0px) rotate(0deg); }
          75% { transform: translateY(-7px) rotate(2deg); }
        }
        @keyframes cozyPetSleepBreathe {
          0%, 100% { transform: translateY(10px) scaleX(1.04) scaleY(0.92); }
          50% { transform: translateY(7px) scaleX(1.08) scaleY(0.97); }
        }
        @keyframes cozyPetDrinkDip {
          0%, 100% { transform: translateY(4px) rotate(0deg); }
          40%, 60% { transform: translateY(14px) rotate(14deg); }
        }
        @keyframes cozyZzzFloat {
          0% { transform: translate(0, 0) scale(0.7); opacity: 0; }
          30% { opacity: 0.95; }
          100% { transform: translate(18px, -42px) scale(1.25); opacity: 0; }
        }
        @keyframes waterRippleExpand {
          0% { transform: scale(0.5); opacity: 0.9; }
          100% { transform: scale(1.45); opacity: 0; }
        }
        @keyframes petChewBounce {
          0%, 100% { transform: scale(1) translateY(0); }
          25% { transform: scale(1.14, 0.9) translateY(4px) rotate(-5deg); }
          50% { transform: scale(0.95, 1.12) translateY(-10px) rotate(5deg); }
          75% { transform: scale(1.1, 0.94) translateY(2px) rotate(-3deg); }
        }
        @keyframes biteFlyToMouth {
          0% { transform: translate(0, -68px) scale(0.9); opacity: 1; }
          100% { transform: translate(0, 8px) scale(0.2); opacity: 0; }
        }
        @keyframes warmHandReach {
          0%, 100% { transform: translate(18px, 0) rotate(-8deg); }
          50% { transform: translate(-12px, -6px) rotate(8deg); }
        }
        @keyframes petHandshakeClasp {
          0%, 100% { transform: translateX(0) rotate(0deg) scale(1); }
          50% { transform: translateX(14px) rotate(8deg) scale(1.08); }
        }
        @keyframes featherSweep {
          0%, 100% { transform: translate(-42px, -12px) rotate(-28deg); }
          50% { transform: translate(42px, -4px) rotate(26deg); }
        }
        @keyframes petTeaseWiggle {
          0%, 100% { transform: translateY(0) rotate(0deg) scale(1); }
          20% { transform: translateY(-12px) rotate(-14deg) scale(1.08); }
          45% { transform: translateY(-6px) rotate(14deg) scale(1.1); }
          70% { transform: translateY(-16px) rotate(-10deg) scale(1.12); }
        }
        @keyframes bouncyBallArc {
          0% { transform: translate(-115px, 0px) rotate(0deg); }
          25% { transform: translate(-40px, -78px) rotate(180deg); }
          50% { transform: translate(95px, 0px) rotate(360deg); }
          75% { transform: translate(25px, -85px) rotate(540deg); }
          100% { transform: translate(-115px, 0px) rotate(720deg); }
        }
        @keyframes petChaseBall {
          0% { transform: translate(-75px, 0px) scaleX(1); }
          25% { transform: translate(-25px, -28px) scaleX(1) rotate(8deg); }
          50% { transform: translate(65px, 0px) scaleX(-1); }
          75% { transform: translate(15px, -32px) scaleX(-1) rotate(-8deg); }
          100% { transform: translate(-75px, 0px) scaleX(1); }
        }
        @keyframes eggViolentShake {
          0%, 100% { transform: translate(0, 0) rotate(0deg) scale(1); }
          15% { transform: translate(-10px, -6px) rotate(-14deg) scale(1.08); }
          30% { transform: translate(10px, -4px) rotate(14deg) scale(1.1); }
          45% { transform: translate(-12px, 2px) rotate(-12deg) scale(1.08); }
          60% { transform: translate(12px, -4px) rotate(12deg) scale(1.1); }
          75% { transform: translate(-6px, 2px) rotate(-8deg) scale(1.05); }
        }
        @keyframes particleFly {
          0% { transform: translate(0, 0) scale(0.4); opacity: 1; }
          70% { opacity: 1; }
          100% { transform: translate(var(--dx), var(--dy)) scale(1.35); opacity: 0; }
        }
      `}</style>

      {/* ====================================================================
          COZY HOME LIVING ROOM STAGE (Multi-Layer Warm Vector Scene)
         ==================================================================== */}
      <div className="relative w-full max-w-xl h-[350px] sm:h-[370px] rounded-3xl overflow-hidden border-2 border-amber-500/40 shadow-2xl bg-[#FFFDF7]">
        {/* Full-screen Golden Hatch Flash Celebration */}
        {showHatchFlash && (
          <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center bg-amber-300/45 backdrop-blur-xs animate-pulse">
            <div className="w-96 h-96 rounded-full bg-gradient-to-r from-amber-300 via-yellow-200 to-orange-400 blur-2xl opacity-90 animate-ping" />
            <div className="absolute text-center">
              <div className="text-4xl md:text-5xl font-black text-slate-950 drop-shadow-lg">
                ✨ 破壳孵化成功！ ✨
              </div>
              <div className="text-lg font-black text-amber-950 mt-2">
                欢迎回家！你的专属 3D 萌宠：{resolvedPet.nameZh} ({resolvedPet.nameMs})
              </div>
            </div>
          </div>
        )}

        {/* 1. VECTOR LIVING ROOM BACKGROUND (Wall, Floor-to-Ceiling Window, Bookshelf, Potted Plant, Perspective Wooden Floor, Rug) */}
        <svg
          viewBox="0 0 640 370"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            {/* Warm Cream Living Room Wall */}
            <linearGradient id="cozyWallGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FFFBEB" />
              <stop offset="65%" stopColor="#FEF3C7" />
              <stop offset="100%" stopColor="#FDE68A" />
            </linearGradient>

            {/* Bright Blue Sky outside Window */}
            <linearGradient id="windowSkyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="65%" stopColor="#BAE6FD" />
              <stop offset="100%" stopColor="#E0F2FE" />
            </linearGradient>

            {/* Sunlight Beam Gradient */}
            <linearGradient id="sunBeamGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.48" />
              <stop offset="60%" stopColor="#FDE047" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>

            {/* Perspective Honey-Oak Wooden Floor */}
            <linearGradient id="woodFloorGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#D97706" />
              <stop offset="45%" stopColor="#B45309" />
              <stop offset="100%" stopColor="#78350F" />
            </linearGradient>

            {/* Cozy Woven Center Rug */}
            <radialGradient id="cozyRugGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFF7ED" />
              <stop offset="78%" stopColor="#FFEDD5" />
              <stop offset="92%" stopColor="#FDBA74" />
              <stop offset="100%" stopColor="#EA580C" />
            </radialGradient>
          </defs>

          {/* Back Living Room Wall */}
          <rect x="0" y="0" width="640" height="232" fill="url(#cozyWallGrad)" />

          {/* Subtle Warm Wallpaper Wainscot Paneling */}
          <rect x="0" y="182" width="640" height="50" fill="#FDE68A" opacity="0.55" />
          <line x1="0" y1="182" x2="640" y2="182" stroke="#F59E0B" strokeWidth="2" opacity="0.4" />

          {/* ---------------- BRIGHT FLOOR-TO-CEILING WINDOW (Left-Center) ---------------- */}
          <g transform="translate(42, 22)">
            {/* Outer Wooden Window Frame */}
            <rect
              x="0"
              y="0"
              width="210"
              height="185"
              rx="12"
              fill="url(#windowSkyGrad)"
              stroke="#92400E"
              strokeWidth="8"
            />
            {/* Golden Sun & Fluffy Clouds */}
            <circle cx="48" cy="40" r="20" fill="#FDE047" opacity="0.95" />
            <circle cx="48" cy="40" r="28" fill="#FEF08A" opacity="0.35" />
            <g fill="#FFFFFF" opacity="0.92">
              <circle cx="132" cy="44" r="14" />
              <circle cx="148" cy="40" r="17" />
              <circle cx="164" cy="45" r="13" />
              <rect x="130" y="44" width="36" height="14" rx="7" />
            </g>
            {/* Rolling Green Hills & Trees Outside Window */}
            <path
              d="M 4 148 Q 55 118 112 142 T 206 136 L 206 181 L 4 181 Z"
              fill="#4ADE80"
            />
            <path
              d="M 4 162 Q 85 138 155 156 T 206 150 L 206 181 L 4 181 Z"
              fill="#16A34A"
            />
            {/* Lush Tree Crowns */}
            <circle cx="36" cy="132" r="22" fill="#15803D" />
            <circle cx="52" cy="128" r="18" fill="#22C55E" />
            <circle cx="172" cy="128" r="24" fill="#15803D" />
            <circle cx="158" cy="134" r="17" fill="#22C55E" />
            {/* Window Mullion Crossbars */}
            <line x1="105" y1="4" x2="105" y2="181" stroke="#92400E" strokeWidth="6" />
            <line x1="4" y1="96" x2="206" y2="96" stroke="#92400E" strokeWidth="6" />
            {/* Soft Curtain Drapes */}
            <path d="M -4 -4 Q 24 90 10 189 L -6 189 Z" fill="#FB923C" opacity="0.82" />
            <path d="M 214 -4 Q 186 90 200 189 L 216 189 Z" fill="#FB923C" opacity="0.82" />
          </g>

          {/* ---------------- COZY WOODEN BOOKSHELF & FRAMED PICTURE (Right-Center Wall) ---------------- */}
          <g transform="translate(375, 42)">
            {/* Small Wooden Bookshelf */}
            <rect
              x="0"
              y="0"
              width="145"
              height="92"
              rx="6"
              fill="#B45309"
              stroke="#78350F"
              strokeWidth="4"
            />
            <rect x="8" y="8" width="129" height="36" fill="#78350F" />
            <rect x="8" y="50" width="129" height="36" fill="#78350F" />
            {/* Colorful Books on Shelf 1 */}
            <rect x="16" y="14" width="11" height="30" rx="2" fill="#EF4444" />
            <rect x="29" y="17" width="12" height="27" rx="2" fill="#3B82F6" />
            <rect x="43" y="12" width="10" height="32" rx="2" fill="#10B981" />
            <rect x="55" y="16" width="13" height="28" rx="2" fill="#F59E0B" />
            <rect
              x="74"
              y="15"
              width="11"
              height="29"
              rx="2"
              transform="rotate(-12 74 44)"
              fill="#A855F7"
            />
            {/* Cute Trophy & Books on Shelf 2 */}
            <circle cx="32" cy="68" r="10" fill="#FBBF24" />
            <rect x="26" y="78" width="12" height="6" fill="#D97706" />
            <rect x="78" y="56" width="12" height="30" rx="2" fill="#EC4899" />
            <rect x="92" y="59" width="14" height="27" rx="2" fill="#06B6D4" />
            <rect x="108" y="54" width="11" height="32" rx="2" fill="#84CC16" />
          </g>

          {/* ---------------- LUSH POTTED GREEN PLANT (Right Corner by Bookshelf) ---------------- */}
          <g transform="translate(548, 128)">
            {/* Terracotta Pot */}
            <polygon
              points="12,68 56,68 48,108 20,108"
              fill="#EA580C"
              stroke="#9A3412"
              strokeWidth="2.5"
            />
            <rect
              x="8"
              y="60"
              width="52"
              height="10"
              rx="4"
              fill="#F97316"
              stroke="#9A3412"
              strokeWidth="2"
            />
            {/* Lush Green Leaves */}
            <path
              d="M 34 62 C 10 42, -6 16, 14 8 C 28 12, 32 38, 34 62 Z"
              fill="#16A34A"
            />
            <path
              d="M 34 62 C 58 40, 74 16, 54 6 C 40 12, 36 38, 34 62 Z"
              fill="#22C55E"
            />
            <path
              d="M 34 62 C 22 26, 28 -4, 36 -4 C 44 -4, 46 26, 34 62 Z"
              fill="#15803D"
            />
            <path
              d="M 34 64 C 2 56, -8 38, 6 30 C 20 32, 28 48, 34 64 Z"
              fill="#4ADE80"
            />
          </g>

          {/* ---------------- PERSPECTIVE HONEY-OAK WOODEN FLOOR ---------------- */}
          <rect x="0" y="230" width="640" height="140" fill="url(#woodFloorGrad)" />
          {/* Wooden Baseboard Molding */}
          <rect x="0" y="224" width="640" height="10" fill="#92400E" />
          <line x1="0" y1="234" x2="640" y2="234" stroke="#451A03" strokeWidth="2" />

          {/* Horizontal & Perspective Plank Lines */}
          <g stroke="#78350F" strokeWidth="1.8" opacity="0.55">
            <line x1="0" y1="262" x2="640" y2="262" />
            <line x1="0" y1="298" x2="640" y2="298" />
            <line x1="0" y1="336" x2="640" y2="336" />
            {/* Perspective converging plank joints */}
            <line x1="110" y1="234" x2="30" y2="370" />
            <line x1="225" y1="234" x2="175" y2="370" />
            <line x1="330" y1="234" x2="330" y2="370" />
            <line x1="435" y1="234" x2="485" y2="370" />
            <line x1="540" y1="234" x2="620" y2="370" />
          </g>

          {/* Warm Sunlight Rays Falling Across Window & Wooden Floor */}
          <polygon points="48,28 248,28 430,365 110,365" fill="url(#sunBeamGrad)" />

          {/* Soft Woven Living Room Center Rug */}
          <ellipse
            cx="320"
            cy="315"
            rx="165"
            ry="38"
            fill="url(#cozyRugGrad)"
            stroke="#F97316"
            strokeWidth="2.5"
            strokeDasharray="8 4"
          />

          {/* ---------------- LEFT: COZY SOFT CIRCULAR PET SLEEPING CUSHION ---------------- */}
          <g transform="translate(46, 272)">
            {/* Cushion Floor Shadow */}
            <ellipse cx="78" cy="44" rx="76" ry="24" fill="#451A03" opacity="0.45" />
            {/* Outer Plush Bolster Ring */}
            <ellipse
              cx="78"
              cy="38"
              rx="72"
              ry="24"
              fill="#FB7185"
              stroke="#E11D48"
              strokeWidth="3"
            />
            {/* Inner Soft Quilted Mattress */}
            <ellipse
              cx="78"
              cy="35"
              rx="54"
              ry="16"
              fill="#FFE4E6"
              stroke="#FDA4AF"
              strokeWidth="2"
            />
            {/* Cute Paw Print Stitch on Cushion */}
            <circle cx="78" cy="36" r="5" fill="#FB7185" opacity="0.55" />
            <circle cx="70" cy="31" r="2.5" fill="#FB7185" opacity="0.55" />
            <circle cx="78" cy="29" r="2.5" fill="#FB7185" opacity="0.55" />
            <circle cx="86" cy="31" r="2.5" fill="#FB7185" opacity="0.55" />
          </g>

          {/* ---------------- RIGHT: REFINED PET WATER BOWL & FOOD BOWL ---------------- */}
          <g transform="translate(454, 276)">
            {/* Small Pet Food Bowl (Back-Right) */}
            <ellipse cx="118" cy="34" rx="34" ry="11" fill="#451A03" opacity="0.4" />
            <path
              d="M 90 22 L 84 34 C 84 42, 152 42, 152 34 L 146 22 Z"
              fill="#F59E0B"
              stroke="#B45309"
              strokeWidth="2.5"
            />
            <ellipse
              cx="118"
              cy="22"
              rx="28"
              ry="9"
              fill="#78350F"
              stroke="#FDE68A"
              strokeWidth="2"
            />
            {/* Kibble granules */}
            <circle cx="110" cy="22" r="3.5" fill="#D97706" />
            <circle cx="118" cy="20" r="3.5" fill="#B45309" />
            <circle cx="125" cy="23" r="3.5" fill="#D97706" />

            {/* Refined Ceramic Water Bowl with Clear Blue Water & Ripples (Front-Right) */}
            <ellipse cx="48" cy="48" rx="44" ry="14" fill="#451A03" opacity="0.45" />
            <path
              d="M 12 32 L 4 46 C 4 56, 92 56, 92 46 L 84 32 Z"
              fill="#38BDF8"
              stroke="#0284C7"
              strokeWidth="2.5"
            />
            <ellipse
              cx="48"
              cy="32"
              rx="36"
              ry="12"
              fill="#E0F2FE"
              stroke="#0284C7"
              strokeWidth="2.5"
            />
            {/* Clear Water Surface */}
            <ellipse cx="48" cy="33" rx="32" ry="9.5" fill="#38BDF8" />
            {/* Static Water Highlight */}
            <ellipse cx="38" cy="31" rx="16" ry="4" fill="#BAE6FD" opacity="0.75" />
            {/* Animated Water Ripples (Always subtle, stronger when DRINKING) */}
            <ellipse
              cx="48"
              cy="33"
              rx="14"
              ry="4.5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2"
              opacity={idleState === 'DRINKING' && !isInteractingNow ? '0.95' : '0.45'}
            />
            {idleState === 'DRINKING' && !isInteractingNow && (
              <ellipse
                cx="48"
                cy="33"
                rx="24"
                ry="7"
                fill="none"
                stroke="#E0F2FE"
                strokeWidth="2"
              />
            )}
          </g>
        </svg>

        {/* 2. TOP STATUS BAR INSIDE LIVING ROOM: Autonomous Daily Life Badge & Mood Indicator */}
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          {/* Current Life State / Interaction Pill */}
          <div className="px-3 py-1.5 rounded-full bg-slate-900/85 backdrop-blur-md border border-amber-400/50 text-white text-xs font-black flex items-center gap-1.5 shadow-lg">
            {!isHatched ? (
              <span>🥚 神秘宠物蛋待破壳 ({eggTapCount}/3)</span>
            ) : stageMeta.isLowEnergy ? (
              <span className="text-rose-300">⚡ 能量不足，请努力赚分唤醒 (需 ≥80 分)</span>
            ) : feedBitesLeft > 0 ? (
              <span className="text-amber-300">
                🍽️ 正在享美食：{currentFoodMeta.emoji} {currentFoodMeta.nameZh} ({feedBitesLeft}/3)
              </span>
            ) : currentPropMode === 'HANDSHAKE' ? (
              <span className="text-amber-300">🤝 正在与你亲密握手 · Salam Mesra</span>
            ) : currentPropMode === 'TEASE' ? (
              <span className="text-pink-300">🪶 羽毛逗乐大笑中 · Bermain Geletek</span>
            ) : currentPropMode === 'TALK' ? (
              <span className="text-emerald-300">💬 正在对你暖心讲话 · Berbual Mesra</span>
            ) : currentPropMode === 'PLAY' ? (
              <span className="text-sky-300">⚽ 正在追逐彩色弹力皮球 · Bermain Bola</span>
            ) : idleState === 'SLEEPING' ? (
              <span className="text-indigo-200">😴 睡垫香甜午睡中 · Sedang Tidur</span>
            ) : idleState === 'DRINKING' ? (
              <span className="text-sky-300">💧 正在水碗旁低头喝水 · Minum Air</span>
            ) : (
              <span className="text-emerald-300">🚶 客厅木地板悠闲漫步中 · Berjalan-jalan</span>
            )}
          </div>

          {/* Mood & Level Indicator */}
          <div className="px-3 py-1.5 rounded-full bg-slate-900/85 backdrop-blur-md border border-slate-700 text-xs font-black text-amber-300 shadow-lg">
            💖 心情 100% · Lv.{stageMeta.stage}
          </div>
        </div>

        {/* 3. TOP-CENTER 3-BITE FEEDING PROP BAR (Visible when feedBitesLeft > 0) */}
        {isHatched && feedBitesLeft > 0 && (
          <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center">
            {/* Food Switcher Pills (肉块 / 西兰花 / 香蕉 / 苹果) */}
            <div className="flex items-center gap-1.5 bg-slate-950/90 border border-amber-400/60 px-2.5 py-1 rounded-full shadow-lg mb-1">
              {PET_FOOD_PROPS_4.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedFoodId(f.id);
                  }}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-black transition-all ${
                    selectedFoodId === f.id
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {f.emoji} {f.nameZh}
                </button>
              ))}
            </div>

            {/* Interactive 3-Bite Counter Banner & Shrinking Food Prop */}
            <div
              onClick={handleFeedBiteClick}
              className="cursor-pointer group flex items-center gap-3 bg-gradient-to-r from-amber-500 via-orange-400 to-amber-500 text-slate-950 px-4 py-1.5 rounded-2xl shadow-xl border-2 border-white hover:scale-105 active:scale-95 transition-all"
            >
              <FoodPropIllustration foodId={selectedFoodId} bitesLeft={feedBitesLeft} />
              <div className="text-left">
                <div className="text-xs sm:text-sm font-black">
                  🍗 剩余喂食次数：{feedBitesLeft} / 3
                </div>
                <div className="text-[11px] font-bold text-amber-950">
                  👆 请点击宠物或食物喂它吃！（一口缩小一截）
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 4. WARM SPEECH BUBBLE OVER PET HEAD (For TALK & Interactive Feedback) */}
        {isHatched && stageSpeech && feedBitesLeft === 0 && (
          <div className="absolute top-13 left-1/2 -translate-x-1/2 z-30 max-w-md w-[88%] px-4 py-2.5 rounded-2xl bg-white/95 border-2 border-amber-400 text-slate-900 shadow-2xl text-center animate-bounce pointer-events-none">
            <div className="text-sm sm:text-base font-black text-slate-950">
              {stageSpeech.zh}
            </div>
            <div className="text-[11px] font-bold text-amber-800 mt-0.5">
              {stageSpeech.ms}
            </div>
          </div>
        )}

        {/* 5. PET / EGG MAIN STAGE AREA ON LIVING ROOM FLOOR */}
        <div
          onClick={!isHatched ? handleEggTap : handleHatchedPetTap}
          style={{
            left: `calc(50% + ${effectiveOffsetPct}%)`,
            transform: 'translateX(-50%)',
          }}
          className="absolute bottom-6 z-20 flex flex-col items-center justify-center cursor-pointer transition-all duration-[1800ms] ease-in-out"
        >
          {/* Heart / Star Particle Burst Overlay */}
          {particles.map((pt) => (
            <span
              key={pt.id}
              style={
                {
                  '--dx': `${pt.dx}px`,
                  '--dy': `${pt.dy}px`,
                  animation: 'particleFly 1.05s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                } as React.CSSProperties
              }
              className="absolute z-40 text-2xl pointer-events-none select-none drop-shadow"
            >
              {pt.glyph}
            </span>
          ))}

          {/* Flying Bite morsel during 3-bite feeding */}
          {isFlyingBite && (
            <div
              className="absolute z-40 text-4xl pointer-events-none"
              style={{ animation: 'biteFlyToMouth 0.36s ease-in forwards' }}
            >
              {currentFoodMeta.emoji}
            </div>
          )}

          {/* Golden Warm Aura Ring during HANDSHAKE */}
          {currentPropMode === 'HANDSHAKE' && (
            <div className="absolute w-48 h-48 rounded-full bg-amber-300/35 border-4 border-amber-300 blur-[1px] animate-ping pointer-events-none" />
          )}

          {/* 3D Warm Friendly Hand Prop extending from right during HANDSHAKE */}
          {currentPropMode === 'HANDSHAKE' && (
            <div
              className="absolute -right-16 bottom-12 z-30 pointer-events-none"
              style={{ animation: 'warmHandReach 0.8s ease-in-out infinite' }}
            >
              <svg viewBox="0 0 110 90" className="w-24 h-20 drop-shadow-xl">
                {/* Warm cuff & sleeve */}
                <rect x="68" y="34" width="38" height="28" rx="8" fill="#F59E0B" stroke="#B45309" strokeWidth="2.5" />
                {/* 3D Friendly Little Hand */}
                <path
                  d="M 70 40 L 34 38 C 24 38, 22 48, 32 50 L 22 50 C 14 50, 14 60, 24 60 L 28 60 C 20 62, 22 70, 32 70 L 58 68 C 66 68, 70 62, 70 54 Z"
                  fill="#FDBA74"
                  stroke="#C2410C"
                  strokeWidth="2.5"
                />
                {/* Thumb reaching up */}
                <path
                  d="M 52 40 C 44 26, 34 26, 36 36 L 44 44"
                  fill="#FDBA74"
                  stroke="#C2410C"
                  strokeWidth="2.5"
                />
              </svg>
            </div>
          )}

          {/* Colorful Fluffy Feather Teasing Wand Prop during TEASE */}
          {currentPropMode === 'TEASE' && (
            <div
              className="absolute -top-10 z-30 pointer-events-none"
              style={{ animation: 'featherSweep 0.75s ease-in-out infinite' }}
            >
              <svg viewBox="0 0 130 110" className="w-28 h-24 drop-shadow-xl">
                {/* Wand Stick */}
                <line x1="108" y1="10" x2="62" y2="62" stroke="#92400E" strokeWidth="4" strokeLinecap="round" />
                {/* Fluffy Colorful Feather Plume */}
                <path
                  d="M 64 58 C 34 42, 10 64, 18 86 C 36 96, 58 78, 64 58 Z"
                  fill="#EC4899"
                  stroke="#BE185D"
                  strokeWidth="2"
                />
                <path
                  d="M 58 62 C 36 52, 20 66, 26 80 C 38 86, 52 74, 58 62 Z"
                  fill="#38BDF8"
                />
                <path
                  d="M 52 66 C 38 60, 28 68, 32 76 C 40 80, 48 72, 52 66 Z"
                  fill="#FACC15"
                />
              </svg>
              <div className="text-center text-lg font-black text-pink-600 drop-shadow">
                😆 哈哈哈~
              </div>
            </div>
          )}

          {/* Floating Zzz... Sleep Bubbles when idleState === 'SLEEPING' */}
          {isHatched && !isInteractingNow && idleState === 'SLEEPING' && (
            <div className="absolute -top-8 right-2 z-30 pointer-events-none">
              <span
                className="inline-block text-xl font-black text-indigo-900 drop-shadow"
                style={{ animation: 'cozyZzzFloat 2.4s ease-in-out infinite' }}
              >
                Zzz... 💤
              </span>
            </div>
          )}

          {/* Water Splash Droplets when idleState === 'DRINKING' */}
          {isHatched && !isInteractingNow && idleState === 'DRINKING' && (
            <div className="absolute bottom-6 -right-8 z-30 pointer-events-none flex items-center gap-1 animate-bounce">
              <span className="text-lg">💧</span>
              <span className="text-sm font-black text-sky-900 bg-sky-100/90 px-2 py-0.5 rounded-full border border-sky-400">
                咕噜咕噜~
              </span>
            </div>
          )}

          {/* Realistic Wooden Floor Contact Shadow beneath Pet */}
          <div className="absolute bottom-1 w-32 h-7 rounded-[100%] bg-amber-950/50 blur-xs pointer-events-none" />

          {/* CASE A: UNHATCHED 3D MYSTERY PET EGG (3-Tap Hatching Ritual) */}
          {!isHatched ? (
            <div
              className="relative z-20 w-44 h-44 flex flex-col items-center justify-center"
              style={{
                animation: isEggShaking ? 'eggViolentShake 0.45s ease-in-out' : undefined,
                filter: 'drop-shadow(0 16px 18px rgba(0, 0, 0, 0.45))',
              }}
            >
              <svg viewBox="0 0 220 240" className="w-36 h-40 overflow-visible">
                <defs>
                  <radialGradient id="egg3dGrad" cx="35%" cy="28%" r="70%">
                    <stop offset="0%" stopColor="#FFFBEB" />
                    <stop offset="38%" stopColor="#FDE68A" />
                    <stop offset="75%" stopColor="#F59E0B" />
                    <stop offset="100%" stopColor="#78350F" />
                  </radialGradient>
                  <linearGradient id="crackGoldGlow" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FFFFFF" />
                    <stop offset="50%" stopColor="#FEF08A" />
                    <stop offset="100%" stopColor="#F97316" />
                  </linearGradient>
                </defs>
                <path
                  d="M 110 22 C 62 22, 34 88, 34 146 C 34 196, 66 222, 110 222 C 154 222, 186 196, 186 146 C 186 88, 158 22, 110 22 Z"
                  fill="url(#egg3dGrad)"
                  stroke="#FDE047"
                  strokeWidth="3.5"
                />
                <ellipse
                  cx="82"
                  cy="74"
                  rx="20"
                  ry="34"
                  transform="rotate(-18 82 74)"
                  fill="#FFFFFF"
                  opacity="0.55"
                />
                <circle cx="138" cy="92" r="12" fill={resolvedPet.primaryColor} opacity="0.55" />
                <circle cx="76" cy="146" r="15" fill={resolvedPet.primaryColor} opacity="0.5" />
                <circle cx="144" cy="162" r="10" fill={resolvedPet.secondaryColor} opacity="0.7" />
                {eggTapCount >= 1 && (
                  <path
                    d="M 110 72 L 96 102 L 118 118 L 100 144"
                    fill="none"
                    stroke="url(#crackGoldGlow)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {eggTapCount >= 2 && (
                  <>
                    <path
                      d="M 118 118 L 146 106 L 160 130 M 96 102 L 68 114 L 56 138 M 100 144 L 124 172 L 106 196"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="112" cy="122" r="14" fill="#FEF08A" opacity="0.85" />
                  </>
                )}
              </svg>
            </div>
          ) : (
            /* CASE B: HATCHED 3D TRANSPARENT WEBP PET IN COZY LIVING ROOM */
            <div
              className="relative z-20 w-44 h-44 flex items-center justify-center transition-transform duration-300"
              style={{
                animation: isPetChewing
                  ? 'petChewBounce 0.65s ease-in-out infinite'
                  : currentPropMode === 'HANDSHAKE'
                  ? 'petHandshakeClasp 0.8s ease-in-out infinite'
                  : currentPropMode === 'TEASE'
                  ? 'petTeaseWiggle 0.7s ease-in-out infinite'
                  : currentPropMode === 'PLAY'
                  ? 'petChaseBall 2.4s ease-in-out infinite'
                  : !isInteractingNow && idleState === 'SLEEPING'
                  ? 'cozyPetSleepBreathe 2.6s ease-in-out infinite'
                  : !isInteractingNow && idleState === 'DRINKING'
                  ? 'cozyPetDrinkDip 1.5s ease-in-out infinite'
                  : 'cozyPetStrollBob 1.3s ease-in-out infinite',
              }}
            >
              <img
                src={imgUrl}
                alt={`${resolvedPet.nameZh} (${resolvedPet.nameMs}) Lv.${stageMeta.stage}`}
                onError={(e) => {
                  if (e.currentTarget.src !== window.location.origin + fallbackUrl) {
                    e.currentTarget.src = fallbackUrl;
                  }
                }}
                className={`w-44 h-44 object-contain select-none pointer-events-none transition-transform duration-300 ${
                  stageMeta.isLowEnergy ? 'grayscale-[35%] opacity-85' : ''
                }`}
                style={{
                  transform: `scaleX(${isInteractingNow ? 1 : facingDir})`,
                  filter: 'drop-shadow(0 16px 18px rgba(0, 0, 0, 0.48))',
                }}
              />
            </div>
          )}
        </div>

        {/* 6. COLORFUL BOUNCY BALL PROP ON FLOOR (During PLAY Interaction) */}
        {isHatched && currentPropMode === 'PLAY' && (
          <div
            className="absolute bottom-10 left-1/2 z-30 pointer-events-none"
            style={{ animation: 'bouncyBallArc 2.4s linear infinite' }}
          >
            <svg viewBox="0 0 64 64" className="w-14 h-14 drop-shadow-xl">
              <circle cx="32" cy="32" r="28" fill="#EF4444" stroke="#FFFFFF" strokeWidth="3" />
              <path d="M 10 20 Q 32 36 54 20" fill="none" stroke="#FACC15" strokeWidth="6" />
              <path d="M 10 44 Q 32 28 54 44" fill="none" stroke="#38BDF8" strokeWidth="6" />
              <circle cx="22" cy="18" r="5" fill="#FFFFFF" opacity="0.7" />
            </svg>
          </div>
        )}

        {/* Low Energy (< 80 points) Overlay Prompt on Floor */}
        {isHatched && stageMeta.isLowEnergy && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-xl bg-rose-950/95 border border-rose-500 text-rose-200 text-xs font-black shadow-lg whitespace-nowrap">
            ⚡ 能量不足，请努力赚分唤醒（恢复至 ≥80 分即可互动）
          </div>
        )}
      </div>

      {/* Hatching Ritual Prompt Button when !isHatched */}
      {!isHatched && (
        <button
          type="button"
          onClick={handleEggTap}
          className="mt-3 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-400 text-slate-950 font-black text-xs md:text-sm shadow-lg shadow-amber-500/25 hover:scale-105 active:scale-95 transition-all"
        >
          🥚 连续点击蛋壳 3 次孵化你的专属萌宠！（{eggTapCount}/3）
        </button>
      )}
    </div>
  );
};
