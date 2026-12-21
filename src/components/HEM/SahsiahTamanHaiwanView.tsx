import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  orderBy,
  limit,
  getDocs,
  addDoc,
} from 'firebase/firestore';
import { db } from '../../firebase';
import {
  DEFAULT_SPI_MERIT_DEMERIT_RULES,
  MeritDemeritRule,
  usePetsManifest,
  PET_INTERACTIONS_5,
  PetInteractionId,
  PetInteractionType,
  PetStageAvatar,
  Pet3DPedestalShowcase,
  getPetImageUrl,
  getPetStage1FallbackUrl,
  resolveEvolutionStage,
} from '../../utils/sahsiahRulesAndPetsCatalog';
import {
  SahsiahStudentAccount,
  SahsiahTransaction,
  SahsiahSchemeConfig,
  RotanConfidentialRecord,
  subscribeUnifiedSahsiahRoster,
  normalizeSahsiahClassName,
  applySahsiahMeritDemerit,
  executePetInteraction,
  changeStudentPetSpecies,
  recordStudentEggTap,
  completeStudentPetHatching,
  triggerWholeClassCelebration,
  applyThreeWeekZeroViolationRehab,
  downloadMeritDemeritTemplateExcel,
  parseUploadedMeritDemeritFile,
  fetchMeritDemeritRulesFromGoogleSheets,
  saveUpdatedMeritDemeritScheme,
  exportMakpWinnersExcel,
  formatSyiling,
  getCurrentAcademicYear,
} from '../../utils/sahsiahEngine';
import {
  ensureBgmStartedOnInteraction,
  isPetAudioMuted,
  togglePetAudioMute,
  subscribePetAudioMute,
  playInteractionSfx,
  playEvolutionLevelUpSfx,
} from '../../utils/petAudio';
import { belongsToSchool } from '../../utils/schoolTenant';
import { PortalKelasTVView } from './PortalKelasTVView';
import {
  ShieldAlert,
  Sparkles,
  Upload,
  Download,
  RefreshCw,
  ExternalLink,
  Award,
  AlertTriangle,
  Lock,
  CheckCircle2,
  Users,
  Tv,
  HeartHandshake,
  FileSpreadsheet,
  Search,
  FileText,
  Smartphone,
  Building2,
  Crown,
  Volume2,
  X,
} from 'lucide-react';

interface SahsiahTamanHaiwanViewProps {
  schoolCode: string;
  currentUserUid: string;
  currentUserName: string;
  currentUserRole: string; // 'admin' | 'guru_besar' | 'pk_pentadbiran' | 'pk_hem' | 'pk_kokurikulum' | 'teacher'
  isGuruBesarOrPK: boolean;
  canAccessRotanConfidential: boolean; // ONLY true for Guru Besar & PK HEM
  taughtClasses?: string[];
  initialViewMode?: 'MOD_GURU' | 'MOD_PENTADBIR';
  initialAdminSubTab?: 'RADAR' | 'SKEMA_RULES' | 'REHAB_MAKP' | 'ROTAN_SULIT';
  jumpToken?: number;
  onNavigateToAISetiausaha?: (prefill: {
    targetTab: 'MEMO' | 'SURAT' | 'SURAT_LANTIKAN' | 'OPR' | 'SIJIL';
    programTitle: string;
    programDate: string;
    skasCode: string;
    recipientName?: string;
    recipientRole?: string;
    makpStudents?: Array<{
      name: string;
      ic: string;
      className: string;
      achievementTitle: string;
    }>;
  }) => void;
}

const ALL_CLASSES = [
  'Prasekolah',
  'Tahun 1',
  'Tahun 2',
  'Tahun 3',
  'Tahun 4',
  'Tahun 5',
  'Tahun 6',
];

export const SahsiahTamanHaiwanView: React.FC<SahsiahTamanHaiwanViewProps> = ({
  schoolCode,
  currentUserUid,
  currentUserName,
  currentUserRole,
  isGuruBesarOrPK,
  canAccessRotanConfidential,
  taughtClasses = [],
  initialViewMode,
  initialAdminSubTab,
  jumpToken = 0,
  onNavigateToAISetiausaha,
}) => {
  const petsCatalog = usePetsManifest();
  const [academicYear] = useState<string>(getCurrentAcademicYear());
  const [audioMuted, setAudioMuted] = useState<boolean>(isPetAudioMuted());
  const [activePetModalStudentId, setActivePetModalStudentId] = useState<string | null>(null);
  const [activeInteractionType, setActiveInteractionType] = useState<PetInteractionType | null>(null);
  const [interactionTriggerKey, setInteractionTriggerKey] = useState<number>(0);
  const [petSpeechBubble, setPetSpeechBubble] = useState<{ zh: string; bm: string } | null>(null);
  const [showPetPickerModal, setShowPetPickerModal] = useState<boolean>(false);

  useEffect(() => {
    const unsub = subscribePetAudioMute((muted) => setAudioMuted(muted));
    return () => unsub();
  }, []);

  // Dual-Mode Switcher for Guru Besar & 3 PKs:
  // On mobile (<768px), default to Mod Guru so principals/PKs entering class can score immediately with one hand
  const [viewMode, setViewMode] = useState<'MOD_GURU' | 'MOD_PENTADBIR'>(() => {
    if (!isGuruBesarOrPK) return 'MOD_GURU';
    if (initialViewMode) return initialViewMode;
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return 'MOD_GURU';
    }
    return 'MOD_PENTADBIR';
  });

  const [adminSubTab, setAdminSubTab] = useState<
    'RADAR' | 'SKEMA_RULES' | 'REHAB_MAKP' | 'ROTAN_SULIT'
  >(() => {
    if (initialAdminSubTab === 'ROTAN_SULIT' && !canAccessRotanConfidential) {
      return 'RADAR';
    }
    return initialAdminSubTab || 'RADAR';
  });

  useEffect(() => {
    if (initialViewMode) {
      setViewMode(isGuruBesarOrPK ? initialViewMode : 'MOD_GURU');
    }
    if (initialAdminSubTab && isGuruBesarOrPK) {
      if (initialAdminSubTab === 'ROTAN_SULIT' && !canAccessRotanConfidential) {
        setAdminSubTab('RADAR');
      } else {
        setAdminSubTab(initialAdminSubTab);
      }
    }
  }, [initialViewMode, initialAdminSubTab, jumpToken, isGuruBesarOrPK, canAccessRotanConfidential]);

  // Embedded Classroom TV preview
  const [openTvClass, setOpenTvClass] = useState<string | null>(null);

  // Ordered classes: pin taught classes to top
  const orderedClasses = useMemo(() => {
    const pinned = ALL_CLASSES.filter((c) =>
      taughtClasses.some((tc) => tc.toLowerCase().includes(c.toLowerCase()))
    );
    const others = ALL_CLASSES.filter((c) => !pinned.includes(c));
    return [...pinned, ...others];
  }, [taughtClasses]);

  const [selectedClass, setSelectedClass] = useState<string>(orderedClasses[0] || 'Tahun 1');
  const [allAccounts, setAllAccounts] = useState<SahsiahStudentAccount[]>([]);
  const [recentTransactions, setRecentTransactions] = useState<SahsiahTransaction[]>([]);
  const [rules, setRules] = useState<MeritDemeritRule[]>(DEFAULT_SPI_MERIT_DEMERIT_RULES);
  const [schemeConfig, setSchemeConfig] = useState<SahsiahSchemeConfig>({
    schoolCode,
    versionLabel: 'SPI Bil. 7/2003 (Versi Asal KPM v1.0)',
    lastUpdatedAt: new Date().toISOString(),
    lastUpdatedBy: 'Sistem iSEPADU AI',
    googleSheetsUrl: '',
    totalRulesCount: DEFAULT_SPI_MERIT_DEMERIT_RULES.length,
  });

  // Mod Guru rapid scoring states
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [ruleFilterType, setRuleFilterType] = useState<'MERIT' | 'DEMERIT'>('MERIT');
  const [selectedRuleCode, setSelectedRuleCode] = useState<string>('M-01');
  const [teacherNote, setTeacherNote] = useState<string>('');
  const [searchStudentQuery, setSearchStudentQuery] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Scheme config states
  const [sheetsUrlInput, setSheetsUrlInput] = useState<string>('');
  const [versionLabelInput, setVersionLabelInput] = useState<string>(
    'SPI Bil. 7/2003 (Semakan Guru 2026)'
  );
  const [syncingScheme, setSyncingScheme] = useState<boolean>(false);

  // Rotan Confidential states (ONLY for Guru Besar & PK HEM)
  const [rotanRecords, setRotanRecords] = useState<RotanConfidentialRecord[]>([]);
  const [rotanStudentId, setRotanStudentId] = useState<string>('');
  const [rotanOffenseCode, setRotanOffenseCode] = useState<string>('B-15');
  const [rotanBodyPart, setRotanBodyPart] = useState<
    'TAPAK_TANGAN' | 'PUNGGUNG_BERLAPIK_PAKAIAN'
  >('TAPAK_TANGAN');
  const [rotanStrokes, setRotanStrokes] = useState<1 | 2 | 3>(1);
  const [rotanPelaksana, setRotanPelaksana] = useState<string>(currentUserName);
  const [rotanSaksi, setRotanSaksi] = useState<string>('');
  const [rotanTarikh, setRotanTarikh] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [rotanCatatan, setRotanCatatan] = useState<string>('');

  const notify = (type: 'success' | 'error', text: string) => {
    setStatusBanner({ type, text });
    setTimeout(() => setStatusBanner(null), 5000);
  };

  const [userManuallyPickedClass, setUserManuallyPickedClass] = useState<boolean>(false);

  // Real-time Unified Roster Subscriber (identical to Akademik & Kokurikulum student roster)
  useEffect(() => {
    const unsub = subscribeUnifiedSahsiahRoster({
      schoolCode,
      academicYear,
      onUpdate: (mergedAccounts) => {
        setAllAccounts(mergedAccounts);
      },
    });
    return () => unsub();
  }, [schoolCode, academicYear]);

  // If the initially selected class has 0 students while another class has students, auto-focus the first populated class
  useEffect(() => {
    if (userManuallyPickedClass || allAccounts.length === 0) return;
    const currentHasStudents = allAccounts.some(
      (a) => normalizeSahsiahClassName(a).toLowerCase() === selectedClass.toLowerCase()
    );
    if (!currentHasStudents) {
      const firstPopulated = orderedClasses.find((cls) =>
        allAccounts.some((a) => normalizeSahsiahClassName(a).toLowerCase() === cls.toLowerCase())
      );
      if (firstPopulated && firstPopulated !== selectedClass) {
        setSelectedClass(firstPopulated);
      }
    }
  }, [allAccounts, orderedClasses, selectedClass, userManuallyPickedClass]);

  // Listen to merit/demerit rules
  useEffect(() => {
    const qRules = query(
      collection(db, 'merit_demerit_rules'),
      where('schoolCode', '==', schoolCode)
    );
    const unsub = onSnapshot(qRules, (snap) => {
      if (!snap.empty) {
        const loaded = snap.docs
          .map((d) => d.data() as MeritDemeritRule)
          .filter((r) => r.isActive !== false)
          .sort((a, b) => a.code.localeCompare(b.code));
        if (loaded.length > 0) {
          setRules(loaded);
        }
      }
    });
    return () => unsub();
  }, [schoolCode]);

  // Listen to scheme config
  useEffect(() => {
    const qCfg = query(
      collection(db, 'sahsiah_config'),
      where('schoolCode', '==', schoolCode)
    );
    const unsub = onSnapshot(qCfg, (snap) => {
      if (!snap.empty) {
        const cfg = snap.docs[0].data() as SahsiahSchemeConfig;
        setSchemeConfig(cfg);
        if (cfg.googleSheetsUrl) setSheetsUrlInput(cfg.googleSheetsUrl);
      }
    });
    return () => unsub();
  }, [schoolCode]);

  // Listen to recent transactions
  useEffect(() => {
    const qTx = query(
      collection(db, 'sahsiah_transactions'),
      where('schoolCode', '==', schoolCode),
      orderBy('createdAt', 'desc'),
      limit(35)
    );
    const unsub = onSnapshot(
      qTx,
      (snap) => {
        setRecentTransactions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      },
      () => {}
    );
    return () => unsub();
  }, [schoolCode]);

  // Listen to confidential rotan records ONLY if user is Guru Besar or PK HEM
  useEffect(() => {
    if (!canAccessRotanConfidential) return;
    const qRotan = query(
      collection(db, 'sahsiah_rotan_records'),
      where('schoolCode', '==', schoolCode)
    );
    const unsub = onSnapshot(
      qRotan,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as RotanConfidentialRecord))
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        setRotanRecords(list);
      },
      () => {}
    );
    return () => unsub();
  }, [schoolCode, canAccessRotanConfidential]);

  const classCountMap = useMemo(() => {
    const map: Record<string, number> = {};
    ALL_CLASSES.forEach((c) => {
      map[c] = 0;
    });
    allAccounts.forEach((a) => {
      const canonical = normalizeSahsiahClassName(a);
      map[canonical] = (map[canonical] || 0) + 1;
    });
    return map;
  }, [allAccounts]);

  const classAccounts = useMemo(() => {
    return allAccounts.filter((a) => {
      const canonical = normalizeSahsiahClassName(a);
      const matchClass = canonical.toLowerCase() === selectedClass.toLowerCase();
      if (!matchClass) return false;
      if (!searchStudentQuery.trim()) return true;
      const q = searchStudentQuery.toLowerCase();
      return (
        a.studentName.toLowerCase().includes(q) ||
        (a.studentNameZh || '').toLowerCase().includes(q)
      );
    });
  }, [allAccounts, selectedClass, searchStudentQuery]);

  const filteredRules = useMemo(() => {
    return rules.filter((r) => r.type === ruleFilterType);
  }, [rules, ruleFilterType]);

  // Submit Rapid Merit/Demerit in Mod Guru (No password needed)
  const handleTeacherRapidSubmit = async () => {
    const rule = rules.find((r) => r.code === selectedRuleCode);
    if (!rule) {
      notify('error', '请选择有效的加扣分条目');
      return;
    }
    if (selectedStudentIds.length === 0) {
      notify('error', '请至少勾选 1 位学生');
      return;
    }

    setSubmitting(true);
    try {
      const targets = allAccounts.filter((a) => selectedStudentIds.includes(a.studentId));
      let escalatedNames: string[] = [];

      for (const st of targets) {
        const res = await applySahsiahMeritDemerit({
          schoolCode,
          academicYear,
          studentId: st.studentId,
          studentName: st.studentName,
          studentNameZh: st.studentNameZh,
          className: st.className,
          gender: st.gender,
          rule,
          recordedByUid: currentUserUid,
          recordedByName: currentUserName,
          notes: teacherNote.trim(),
        });
        if (res.escalatedFromRingan) {
          escalatedNames.push(st.studentNameZh || st.studentName);
        }
      }

      setSelectedStudentIds([]);
      setTeacherNote('');

      if (escalatedNames.length > 0) {
        notify(
          'error',
          `⚠️ 已记录！注意：${escalatedNames.join('、')} 累计轻微违纪已达 ≥3 次，系统已依据《SPI Bil. 7/2003》自动升级为中度违纪 (-10分)！`
        );
      } else {
        notify(
          'success',
          `✅ 已成功为 ${targets.length} 位学生记录 [${rule.code} ${rule.descZh}]，班级电视已实时同步！`
        );
      }
    } catch (err: any) {
      notify('error', err?.message || '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  // Whole-class celebration from Mod Guru
  const handleModGuruWholeClassCelebrate = async () => {
    setSubmitting(true);
    try {
      const accMap = new Map<string, SahsiahStudentAccount>();
      classAccounts.forEach((a) => accMap.set(a.studentId, a));
      const count = await triggerWholeClassCelebration({
        schoolCode,
        academicYear,
        className: selectedClass,
        students: classAccounts.map((a) => ({
          studentId: a.studentId,
          studentName: a.studentName,
          noKp: a.noKp,
          className: a.className,
          gender: a.gender,
        })),
        accountsMap: accMap,
        recordedByUid: currentUserUid,
        recordedByName: currentUserName,
        reasonZh: `🎉 ${currentUserName} 发起全班集体庆祝 (+0.5 爱心币)`,
      });
      notify('success', `🎉 已为 ${selectedClass} 全班 ${count} 位学生每人派发 +0.5 枚爱心币！`);
    } catch (err: any) {
      notify('error', err?.message || '派发失败');
    } finally {
      setSubmitting(false);
    }
  };

  // Excel upload override
  const handleUploadExcelRules = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSyncingScheme(true);
    try {
      const parsed = await parseUploadedMeritDemeritFile(file);
      await saveUpdatedMeritDemeritScheme({
        schoolCode,
        rules: parsed,
        versionLabel: `${versionLabelInput} (Excel: ${file.name})`,
        updatedBy: currentUserName,
        googleSheetsUrl: sheetsUrlInput,
      });
      notify(
        'success',
        `✅ 成功导入并激活 ${parsed.length} 条最新加扣分规则！学生历史积分不受影响。`
      );
    } catch (err: any) {
      notify('error', err?.message || '读取 Excel 失败');
    } finally {
      setSyncingScheme(false);
      e.target.value = '';
    }
  };

  // Sync from Google Sheets
  const handleSyncFromGoogleSheets = async () => {
    if (!sheetsUrlInput.trim()) {
      notify('error', '请先粘贴学校行为准则 Google Sheets 链接');
      return;
    }
    setSyncingScheme(true);
    try {
      const parsed = await fetchMeritDemeritRulesFromGoogleSheets(sheetsUrlInput);
      await saveUpdatedMeritDemeritScheme({
        schoolCode,
        rules: parsed,
        versionLabel: `${versionLabelInput} (Google Sheets Segerak)`,
        updatedBy: currentUserName,
        googleSheetsUrl: sheetsUrlInput,
      });
      notify(
        'success',
        `✅ 已从 Google Sheets 一键同步 ${parsed.length} 条最新加扣分规则至 Firestore！`
      );
    } catch (err: any) {
      notify('error', err?.message || 'Google Sheets 同步失败');
    } finally {
      setSyncingScheme(false);
    }
  };

  // 3-Week Zero Violation Rehabilitation (+3 points)
  const handleRunThreeWeekRehab = async () => {
    setSubmitting(true);
    try {
      const res = await applyThreeWeekZeroViolationRehab({
        schoolCode,
        academicYear,
        recordedByUid: currentUserUid,
        recordedByName: currentUserName,
      });
      if (res.restoredCount === 0) {
        notify('success', '当前所有学生均无需修复或近 21 天已有记录。');
      } else {
        notify(
          'success',
          `🌱 改过自新机制已执行！共为 ${res.restoredCount} 位连续 3 周零违规学生自动恢复 +3 分：${res.studentNames.join('、')}`
        );
      }
    } catch (err: any) {
      notify('error', err?.message || '执行失败');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Confidential Rotan Record (Strict SPI Bil. 7/2003 Compliance)
  const handleSaveRotanRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAccessRotanConfidential) {
      notify('error', '权限拒绝：仅 Guru Besar 与 PK HEM 可访问及录入体罚机密档案');
      return;
    }
    const targetStudent = allAccounts.find((a) => a.studentId === rotanStudentId);
    if (!targetStudent) {
      notify('error', '请选择男学生');
      return;
    }
    // Statutory Hard-Block for Female Students
    const g = String(targetStudent.gender || '').toUpperCase();
    if (g === 'P' || g === 'PEREMPUAN' || g === 'F' || g === 'FEMALE') {
      notify(
        'error',
        '⛔ 法定强拦截：《SPI Bil. 7/2003》严禁对女学生 (Perempuan) 实施任何形式的鞭打 (Rotan)！'
      );
      return;
    }
    if (!rotanPelaksana.trim() || !rotanSaksi.trim()) {
      notify('error', '必须完整填写执行人 (Pelaksana) 与在场见证教师 (Saksi)');
      return;
    }

    const offenseRule =
      rules.find((r) => r.code === rotanOffenseCode) ||
      DEFAULT_SPI_MERIT_DEMERIT_RULES.find((r) => r.code === rotanOffenseCode);

    setSubmitting(true);
    try {
      const record: RotanConfidentialRecord = {
        schoolCode,
        academicYear,
        studentId: targetStudent.studentId,
        studentName: targetStudent.studentName,
        className: targetStudent.className,
        gender: 'L',
        offenseCode: rotanOffenseCode,
        offenseDesc: offenseRule
          ? `${offenseRule.descBm} (${offenseRule.descZh})`
          : rotanOffenseCode,
        bodyPart: rotanBodyPart,
        strokesCount: rotanStrokes,
        pelaksanaName: rotanPelaksana.trim(),
        saksiName: rotanSaksi.trim(),
        tarikhMasa: rotanTarikh,
        catatanSulit: rotanCatatan.trim(),
        createdByUid: currentUserUid,
        createdAt: new Date().toISOString(),
      };
      await addDoc(collection(db, 'sahsiah_rotan_records'), record);
      setRotanCatatan('');
      setRotanSaksi('');
      notify('success', '🔒 已加密保存《Rekod Sulit Hukuman Rotan》机密档案（仅 GB 及 PK HEM 可查阅）');
    } catch (err: any) {
      notify('error', err?.message || '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  // Analytics & MAKP Winner filtering
  const analytics = useMemo(() => {
    const escalatedLightStudents = allAccounts.filter((a) => (a.ringanCount || 0) >= 3);
    const dormantEggStudents = allAccounts.filter((a) => (a.skorEvolusi || 80) < 80);
    const makpTokohWinners = allAccounts.filter((a) => (a.skorEvolusi || 80) >= 130);
    const makpTerpujiWinners = allAccounts.filter(
      (a) => (a.skorEvolusi || 80) >= 110 && (a.skorEvolusi || 80) <= 129
    );
    const maleStudentsOnly = allAccounts.filter((a) => {
      const g = String(a.gender || 'L').toUpperCase();
      return g !== 'P' && g !== 'PEREMPUAN' && g !== 'F';
    });
    return {
      escalatedLightStudents,
      dormantEggStudents,
      makpTokohWinners,
      makpTerpujiWinners,
      maleStudentsOnly,
    };
  }, [allAccounts]);

  const activePetModalAccount = useMemo(
    () =>
      activePetModalStudentId
        ? allAccounts.find((a) => a.studentId === activePetModalStudentId) || null
        : null,
    [allAccounts, activePetModalStudentId]
  );

  if (openTvClass) {
    return (
      <PortalKelasTVView
        schoolCode={schoolCode}
        initialClassName={openTvClass}
        onLogout={() => setOpenTvClass(null)}
        embeddedMode={true}
        onCloseEmbedded={() => setOpenTvClass(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Module Header & Dual-Mode Segmented Switcher for GB & 3 PKs */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 md:p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-black">
                HEM · SKAS 3.3.2.1 &amp; Std 5.3 Kemenjadian Sahsiah
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-bold">
                SPI Bil. 7/2003 · 全年累计双轨制 ({academicYear})
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-black text-white mt-1.5">
              Sahsiah Bersepadu &amp; Taman Haiwan Kelas · 学生品行积分与互动宠物园系统
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              荣誉成长总分（初始 80 分，决定 1–10 阶进化与年终卓越品行奖，永不因互动扣减） + 爱心互动币（初始 2 枚见面礼，每 +1 正向分获 +0.5 枚）
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* BGM Music On / Mute Toggle */}
            <button
              type="button"
              onClick={() => togglePetAudioMute()}
              className={`px-3.5 py-2.5 rounded-xl font-black text-xs flex items-center gap-1.5 border transition-all ${
                !audioMuted
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <span>{!audioMuted ? '🔊 音乐开' : '🔇 静音'}</span>
            </button>

            {/* Classroom TV quick launcher */}
            <button
              onClick={() => {
                ensureBgmStartedOnInteraction();
                setOpenTvClass(selectedClass);
              }}
              className="px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-black text-xs flex items-center gap-2 transition-all"
            >
              <Tv className="w-4 h-4" />
              <span>📺 打开 {selectedClass} 班级电视大屏</span>
            </button>

            {/* Dual-Mode Segmented Switcher for Guru Besar & 3 PKs */}
            {isGuruBesarOrPK && (
              <div className="bg-slate-950 p-1 rounded-2xl border border-slate-800 flex items-center">
                <button
                  onClick={() => setViewMode('MOD_GURU')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all ${
                    viewMode === 'MOD_GURU'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>📱 Mod Guru (教学记分端)</span>
                </button>
                <button
                  onClick={() => setViewMode('MOD_PENTADBIR')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all ${
                    viewMode === 'MOD_PENTADBIR'
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>🏛️ Mod Pentadbir (HEM 行政监管台)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Status Notification Toast / Prominent Top Red Error Banner */}
      {statusBanner && (
        <div
          className={`p-4 rounded-2xl border-2 font-black text-sm flex items-center justify-between shadow-xl ${
            statusBanner.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200'
              : 'bg-rose-600 border-rose-300 text-white'
          }`}
        >
          <span>{statusBanner.type === 'error' ? `🚨 ${statusBanner.text}` : statusBanner.text}</span>
          <button
            onClick={() => setStatusBanner(null)}
            className="text-xs underline ml-4 opacity-90"
          >
            关闭
          </button>
        </div>
      )}

      {/* =====================================================================
          MODE 1: 📱 MOD GURU (One-Handed Mobile Rapid Scoring Panel)
         ===================================================================== */}
      {viewMode === 'MOD_GURU' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 cols: Class Pinned Selector + Student Cards */}
          <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-xs font-black uppercase text-emerald-400">
                  📱 教师极速记分台（已登录教师免输 12345678 密码）
                </span>
                <h2 className="text-lg font-black text-white">
                  步骤 1：选择班级与学生 ({selectedClass})
                </h2>
              </div>

              <button
                onClick={handleModGuruWholeClassCelebrate}
                disabled={submitting}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>🎉 全班集体奖励 (+0.5 爱心币)</span>
              </button>
            </div>

            {/* Class tabs (Taught classes pinned first) */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {orderedClasses.map((cls) => {
                const isPinned = taughtClasses.some((tc) =>
                  tc.toLowerCase().includes(cls.toLowerCase())
                );
                const active = selectedClass === cls;
                const clsCount = classCountMap[cls] || 0;
                return (
                  <button
                    key={cls}
                    onClick={() => {
                      setUserManuallyPickedClass(true);
                      setSelectedClass(cls);
                      setSelectedStudentIds([]);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black whitespace-nowrap border transition-all flex items-center gap-1.5 ${
                      active
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <span>
                      {cls} ({clsCount})
                    </span>
                    {isPinned && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300">
                        任教置顶
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Search & Batch Select */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchStudentQuery}
                  onChange={(e) => setSearchStudentQuery(e.target.value)}
                  placeholder="搜索学生姓名..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedStudentIds(classAccounts.map((a) => a.studentId))
                  }
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300"
                >
                  全选本班 ({classAccounts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-400"
                >
                  清空 ({selectedStudentIds.length})
                </button>
              </div>
            </div>

            {/* Student Selection Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[460px] overflow-y-auto p-1">
              {classAccounts.map((acc) => {
                const checked = selectedStudentIds.includes(acc.studentId);
                const stage = resolveEvolutionStage(acc.skorEvolusi);
                const petSpecies =
                  petsCatalog.find((p) => p.id === acc.petSpeciesId) || petsCatalog[0];
                return (
                  <div
                    key={acc.studentId}
                    className={`p-3 rounded-2xl border text-left transition-all flex items-center gap-2.5 relative ${
                      checked
                        ? 'bg-emerald-500/20 border-emerald-400 text-white shadow'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-200'
                    }`}
                  >
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        ensureBgmStartedOnInteraction();
                        setActivePetModalStudentId(acc.studentId);
                        setPetSpeechBubble(null);
                        setShowPetPickerModal(false);
                      }}
                      title="点击打开 3D 悬浮萌宠展示台与破壳孵化"
                      className="cursor-pointer shrink-0 hover:scale-105 transition-transform"
                    >
                      <PetStageAvatar
                        pet={petSpecies}
                        skorEvolusi={acc.skorEvolusi}
                        size="sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedStudentIds((prev) =>
                          prev.includes(acc.studentId)
                            ? prev.filter((id) => id !== acc.studentId)
                            : [...prev, acc.studentId]
                        )
                      }
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="font-black text-xs truncate">
                        {acc.studentNameZh
                          ? `${acc.studentNameZh} ${acc.studentName}`
                          : acc.studentName}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] mt-0.5 flex-wrap">
                        <span className="text-emerald-400 font-bold">{acc.skorEvolusi}分</span>
                        <span className="text-amber-300 font-bold">
                          🪙{formatSyiling(acc.syilingInteraksi)}
                        </span>
                        <span className="text-slate-400">Lv.{stage.stage}</span>
                      </div>
                      <div className="text-[10px] text-amber-300/90 truncate mt-0.5">
                        {petSpecies.nameZh} · 点击头像互动
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right 5 cols: SPI Bil. 7/2003 Rule Picker & 1-Tap Submit */}
          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white">
                  步骤 2：选择加分 / 违纪条目
                </h2>
                <div className="bg-slate-950 p-1 rounded-xl border border-slate-800 flex">
                  <button
                    type="button"
                    onClick={() => {
                      setRuleFilterType('MERIT');
                      const firstM = rules.find((r) => r.type === 'MERIT');
                      if (firstM) setSelectedRuleCode(firstM.code);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black ${
                      ruleFilterType === 'MERIT'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    🌟 正向加分 (Merit)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRuleFilterType('DEMERIT');
                      const firstD = rules.find((r) => r.type === 'DEMERIT');
                      if (firstD) setSelectedRuleCode(firstD.code);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black ${
                      ruleFilterType === 'DEMERIT'
                        ? 'bg-rose-500 text-white'
                        : 'text-slate-400'
                    }`}
                  >
                    ⚠️ 违纪扣分 (SSD)
                  </button>
                </div>
              </div>

              {/* Rule Cards */}
              <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
                {filteredRules.map((rule) => {
                  const active = selectedRuleCode === rule.code;
                  return (
                    <button
                      key={rule.code}
                      type="button"
                      onClick={() => setSelectedRuleCode(rule.code)}
                      className={`w-full p-3 rounded-2xl border text-left transition-all ${
                        active
                          ? rule.type === 'MERIT'
                            ? 'bg-emerald-500/20 border-emerald-400 text-white'
                            : 'bg-rose-500/20 border-rose-400 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black px-2 py-0.5 rounded bg-slate-800 text-amber-300">
                          {rule.code} · {rule.category}
                        </span>
                        <span
                          className={`text-xs font-black ${
                            rule.type === 'MERIT' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {rule.type === 'MERIT'
                            ? `+${rule.points} 分 (+${formatSyiling(rule.points * 0.5)} 🪙)`
                            : `${rule.points} 分`}
                        </span>
                      </div>
                      <div className="text-xs font-bold mt-1.5">{rule.descZh}</div>
                      <div className="text-[11px] text-slate-400">{rule.descBm}</div>
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={teacherNote}
                onChange={(e) => setTeacherNote(e.target.value)}
                placeholder="备注说明 (选填，如：主动协助整理图书馆)..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
            </div>

            <button
              type="button"
              onClick={handleTeacherRapidSubmit}
              disabled={submitting || selectedStudentIds.length === 0}
              className={`w-full py-3.5 rounded-2xl font-black text-sm shadow-lg transition-all flex items-center justify-center gap-2 ${
                ruleFilterType === 'MERIT'
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-40'
                  : 'bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {submitting
                  ? '正在同步至云端与班级电视...'
                  : `立即提交记录 (${selectedStudentIds.length} 位学生)`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODE 2: 🏛️ MOD PENTADBIR (HEM Administrative Console)
         ===================================================================== */}
      {viewMode === 'MOD_PENTADBIR' && (
        <div className="space-y-6">
          {/* Sub-navigation inside HEM Admin Mode */}
          <div className="flex flex-wrap items-center gap-2 bg-slate-900 border border-slate-800 p-2 rounded-2xl">
            <button
              onClick={() => setAdminSubTab('RADAR')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 ${
                adminSubTab === 'RADAR'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
              <span>📊 全校品行雷达与 3 次轻微违纪升级预警</span>
            </button>

            <button
              onClick={() => setAdminSubTab('SKEMA_RULES')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 ${
                adminSubTab === 'SKEMA_RULES'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>🔄 Pengurusan Skema Merit-Demerit (行为准则版本更新)</span>
            </button>

            <button
              onClick={() => setAdminSubTab('REHAB_MAKP')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 ${
                adminSubTab === 'REHAB_MAKP'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Award className="w-4 h-4" />
              <span>🏆 3周零违规修复 (+3分) 与年终 MAKP 颁奖导出</span>
            </button>

            {/* STRICT RBAC: Rekod Sulit Hukuman Rotan ONLY visible to Guru Besar & PK HEM */}
            {canAccessRotanConfidential && (
              <button
                onClick={() => setAdminSubTab('ROTAN_SULIT')}
                className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 ${
                  adminSubTab === 'ROTAN_SULIT'
                    ? 'bg-rose-600 text-white'
                    : 'text-rose-300 bg-rose-950/40 border border-rose-500/30 hover:bg-rose-950/70'
                }`}
              >
                <Lock className="w-4 h-4" />
                <span>🔒 Rekod Sulit Hukuman Rotan (仅 GB &amp; PK HEM 机密档案)</span>
              </button>
            )}
          </div>

          {/* -----------------------------------------------------------------
              SUB-TAB 1: RADAR & SPI Bil. 7/2003 >=3 Light Offenses Escalation
             ----------------------------------------------------------------- */}
          {adminSubTab === 'RADAR' && (
            <div className="space-y-6">
              {/* KPI Summary Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                  <div className="text-xs font-bold text-slate-400">全校建档学生总数</div>
                  <div className="text-2xl font-black text-white mt-1">
                    {allAccounts.length} 人
                  </div>
                  <div className="text-[11px] text-emerald-400 mt-1">
                    初始 80 成长分 · 2 枚见面礼爱心币
                  </div>
                </div>

                <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-4">
                  <div className="text-xs font-bold text-amber-300">
                    皇冠终极神兽 (≥130 分 · 卓越品行奖)
                  </div>
                  <div className="text-2xl font-black text-amber-400 mt-1">
                    {analytics.makpTokohWinners.length} 人
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    优良品行奖 (110–129 分): {analytics.makpTerpujiWinners.length} 人
                  </div>
                </div>

                <div className="bg-slate-900 border border-rose-500/40 rounded-2xl p-4">
                  <div className="text-xs font-bold text-rose-300">
                    SPI Bil. 7/2003 轻微违纪 ≥3 次升级预警
                  </div>
                  <div className="text-2xl font-black text-rose-400 mt-1">
                    {analytics.escalatedLightStudents.length} 人
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    满 3 次轻微违纪自动升级中度违纪 (-10分)
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                  <div className="text-xs font-bold text-slate-400">
                    Lv.1 能量不足 (&lt;80 分需辅导修复)
                  </div>
                  <div className="text-2xl font-black text-orange-400 mt-1">
                    {analytics.dormantEggStudents.length} 人
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    连续 3 周零违规自动恢复 +3 分
                  </div>
                </div>
              </div>

              {/* Escalation Warning List & Recent Activity */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5">
                  <h3 className="text-base font-black text-white flex items-center gap-2 mb-3">
                    <AlertTriangle className="w-5 h-5 text-rose-400" />
                    <span>《SPI Bil. 7/2003》轻微违纪累计 ≥3 次升级预警名单</span>
                  </h3>
                  {analytics.escalatedLightStudents.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400 bg-slate-950 rounded-2xl border border-slate-800">
                      ✅ 当前全校无学生触发“轻微违纪累计 ≥ 3 次”升级预警。
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-80 overflow-y-auto">
                      {analytics.escalatedLightStudents.map((st) => (
                        <div
                          key={st.studentId}
                          className="p-3.5 rounded-2xl bg-rose-950/30 border border-rose-500/40 flex items-center justify-between"
                        >
                          <div>
                            <div className="font-black text-sm text-white">
                              {st.studentNameZh
                                ? `${st.studentNameZh} (${st.studentName})`
                                : st.studentName}{' '}
                              · <span className="text-amber-300">{st.className}</span>
                            </div>
                            <div className="text-xs text-rose-300 mt-0.5">
                              轻微违纪累计: {st.ringanCount} 次 · 中度违纪: {st.sederhanaCount} 次 · 严重违纪: {st.beratCount} 次
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-black text-rose-400">
                              {st.skorEvolusi} 分
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold">
                              需转介辅导 (B&amp;K)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live Whole-School Sahsiah Feed */}
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5">
                  <h3 className="text-base font-black text-white flex items-center gap-2 mb-3">
                    <Sparkles className="w-5 h-5 text-amber-400" />
                    <span>全校实时品行积分与跨模块联动流水</span>
                  </h3>
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {recentTransactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-black text-white">
                            {tx.studentName} ({tx.className}) ·{' '}
                            <span className="text-amber-300">{tx.ruleCode}</span>
                          </div>
                          <div className="text-slate-400 mt-0.5">
                            {tx.ruleDescZh || tx.ruleDescBm}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            记录人: {tx.recordedByName} · 模块: {tx.sourceModule}
                          </div>
                        </div>
                        <div className="text-right font-black">
                          {tx.pointsDelta !== 0 && (
                            <div
                              className={
                                tx.pointsDelta > 0 ? 'text-emerald-400' : 'text-rose-400'
                              }
                            >
                              {tx.pointsDelta > 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} 分
                            </div>
                          )}
                          {tx.coinsDelta !== 0 && (
                            <div className="text-amber-300">
                              {tx.coinsDelta > 0
                                ? `+${formatSyiling(tx.coinsDelta)}`
                                : formatSyiling(tx.coinsDelta)}{' '}
                              🪙
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* -----------------------------------------------------------------
              SUB-TAB 2: PENGURUSAN SKEMA MERIT-DEMERIT (Dynamic Rule Sync Center)
             ----------------------------------------------------------------- */}
          {adminSubTab === 'SKEMA_RULES' && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
                <div>
                  <span className="text-xs font-black uppercase text-amber-400">
                    Pengurusan Skema Merit-Demerit · 动态行为准则上传与同步中心
                  </span>
                  <h3 className="text-xl font-black text-white mt-0.5">
                    当前生效版本：{schemeConfig.versionLabel}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    最后更新时间：{new Date(schemeConfig.lastUpdatedAt).toLocaleString()} · 更新人：{schemeConfig.lastUpdatedBy} · 共 {rules.length} 条生效准则（平滑更新规则，绝不清空学生已累计的历史积分）
                  </p>
                </div>

                <button
                  onClick={() => downloadMeritDemeritTemplateExcel(rules)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg"
                >
                  <Download className="w-4 h-4" />
                  <span>📥 Muat Turun Templat Excel (下载标准模板)</span>
                </button>
              </div>

              {/* Google Sheets Binding & Local Excel Upload */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Method A: Google Sheets Link Sync */}
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="text-sm font-black text-white flex items-center gap-2">
                    <span>🔗 方式一：Google Sheets 在线链接绑定与一键同步</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    全校老师在 Google Sheets 共同修订加扣分代码、描述与分值后，点击「Segerak Versi Terkini」即可自动通过 CSV 导出接口更新至 Firestore (`merit_demerit_rules`)。
                  </p>
                  <input
                    type="text"
                    value={versionLabelInput}
                    onChange={(e) => setVersionLabelInput(e.target.value)}
                    placeholder="版本号标签 (如: Semakan Mesyuarat Guru Bil. 2/2026)"
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white"
                  />
                  <input
                    type="url"
                    value={sheetsUrlInput}
                    onChange={(e) => setSheetsUrlInput(e.target.value)}
                    placeholder="粘贴 Google Sheets 共享链接 (https://docs.google.com/spreadsheets/d/...)"
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white"
                  />
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleSyncFromGoogleSheets}
                      disabled={syncingScheme}
                      className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-4 h-4 ${syncingScheme ? 'animate-spin' : ''}`} />
                      <span>Segerak Versi Terkini (一键同步最新准则)</span>
                    </button>

                    {sheetsUrlInput.trim() && (
                      <a
                        href={sheetsUrlInput.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Google Sheets</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Method B: Local Excel (.xlsx / .csv) Upload Override */}
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3 flex flex-col justify-between">
                  <div>
                    <div className="text-sm font-black text-white">
                      📂 方式二：本地上传修改后的 Excel (.xlsx / .csv) 即时覆盖
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      下载上方标准模板修改后直接上传，系统将平滑替换当前生效的加扣分规则库，保留全部学生已累计的历史成长分与爱心币。
                    </p>
                  </div>

                  <label className="cursor-pointer border-2 border-dashed border-slate-700 hover:border-amber-400 rounded-2xl p-6 text-center transition-all block">
                    <Upload className="w-7 h-7 text-amber-400 mx-auto mb-2" />
                    <div className="text-xs font-black text-white">
                      点击选择本地 Excel (.xlsx / .csv) 文件上传覆盖
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      支持列：Kod, Jenis (MERIT/DEMERIT), Kategori, Penerangan_BM, Penerangan_ZH, Markah
                    </div>
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleUploadExcelRules}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Active Rules Table Preview */}
              <div>
                <h4 className="text-sm font-black text-white mb-2.5">
                  当前生效《SPI Bil. 7/2003》规则库一览 ({rules.length} 条：M-01~M-21, R-01~R-27, S-01~S-10, B-01~B-35)
                </h4>
                <div className="max-h-96 overflow-y-auto rounded-2xl border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950 text-slate-400 sticky top-0">
                      <tr>
                        <th className="p-3">代码 (Kod)</th>
                        <th className="p-3">类别 (Kategori)</th>
                        <th className="p-3">马来文描述 (BM)</th>
                        <th className="p-3">华文描述 (ZH)</th>
                        <th className="p-3 text-right">分值 / 爱心币</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 bg-slate-900">
                      {rules.map((r) => (
                        <tr key={r.code} className="hover:bg-slate-800/50">
                          <td className="p-3 font-black text-amber-300">{r.code}</td>
                          <td className="p-3">{r.category}</td>
                          <td className="p-3 text-slate-300">{r.descBm}</td>
                          <td className="p-3 font-bold text-white">{r.descZh}</td>
                          <td
                            className={`p-3 text-right font-black ${
                              r.type === 'MERIT' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {r.type === 'MERIT'
                              ? `+${r.points} 分 (+${formatSyiling(r.points * 0.5)} 🪙)`
                              : `${r.points} 分`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* -----------------------------------------------------------------
              SUB-TAB 3: 3-Week Zero-Violation Rehab & Year-End MAKP Awards
             ----------------------------------------------------------------- */}
          {adminSubTab === 'REHAB_MAKP' && (
            <div className="space-y-6">
              {/* 3-Week Zero Violation Rehabilitation Card */}
              <div className="bg-slate-900 border border-emerald-500/40 rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-black uppercase text-emerald-400">
                    🌱 改过自新正向修复机制 (Program Pemulihan Sahsiah 3 Minggu Sifar Kesalahan)
                  </span>
                  <h3 className="text-lg font-black text-white mt-0.5">
                    连续 3 周（21 天）零违规自动恢复 +3 荣誉成长分
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    帮助曾被扣分或宠物处于阶段 1 休眠虚弱蛋（&lt;75 分）的学生通过持续良好表现恢复至 ≥75 分，重新唤醒宠物互动。
                  </p>
                </div>

                <button
                  onClick={handleRunThreeWeekRehab}
                  disabled={submitting}
                  className="px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg"
                >
                  <HeartHandshake className="w-4 h-4" />
                  <span>一键核验并执行 3 周零违规 (+3 分) 修复</span>
                </button>
              </div>

              {/* Year-End MAKP Awards Export & 1-Click Send to Penjana Sijil */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <span className="text-xs font-black uppercase text-amber-400">
                      🏆 Majlis Apresiasi Kecemerlangan Murid (MAKP) · 年终颁奖典礼自动筛选
                    </span>
                    <h3 className="text-xl font-black text-white mt-0.5">
                      卓越品行模范奖 (≥130 分) 与 优良品行表扬状 (110–129 分)
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      onClick={() => exportMakpWinnersExcel(allAccounts, academicYear)}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-2 border border-slate-700"
                    >
                      <Download className="w-4 h-4 text-amber-400" />
                      <span>导出 MAKP 获奖名单 (.xlsx)</span>
                    </button>

                    {onNavigateToAISetiausaha && (
                      <button
                        onClick={() => {
                          const winners = [
                            ...analytics.makpTokohWinners.map((w) => ({
                              name: w.studentNameZh
                                ? `${w.studentName} (${w.studentNameZh})`
                                : w.studentName,
                              ic: w.studentId,
                              className: w.className,
                              achievementTitle: `ANUGERAH TOKOH SAHSIAH TERPUJI (${w.skorEvolusi} MARKAH)`,
                            })),
                            ...analytics.makpTerpujiWinners.map((w) => ({
                              name: w.studentNameZh
                                ? `${w.studentName} (${w.studentNameZh})`
                                : w.studentName,
                              ic: w.studentId,
                              className: w.className,
                              achievementTitle: `SIJIL SAHSIAH TERPUJI (${w.skorEvolusi} MARKAH)`,
                            })),
                          ];
                          onNavigateToAISetiausaha({
                            targetTab: 'SIJIL',
                            programTitle: `MAJLIS APRESIASI KECEMERLANGAN MURID (MAKP) — ANUGERAH SAHSIAH TERPUJI ${academicYear}`,
                            programDate: new Date().toISOString().slice(0, 10),
                            skasCode: '3.3.2.1',
                            makpStudents: winners,
                          });
                        }}
                        className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg"
                      >
                        <Award className="w-4 h-4" />
                        <span>🎓 一键导入「Penjana Sijil」批量打印荣誉文凭</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* >= 130 Tokoh Sahsiah */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-amber-500/40">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                        <Crown className="w-4 h-4" />
                        <span>卓越品行模范奖 (≥ 130 分 · 皇冠终极形态)</span>
                      </span>
                      <span className="text-xs font-black px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                        {analytics.makpTokohWinners.length} 人
                      </span>
                    </div>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {analytics.makpTokohWinners.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                          暂无学生达到 ≥ 130 分
                        </p>
                      ) : (
                        analytics.makpTokohWinners.map((w) => (
                          <div
                            key={w.studentId}
                            className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between text-xs"
                          >
                            <span className="font-bold text-white">
                              {w.studentNameZh
                                ? `${w.studentNameZh} (${w.studentName})`
                                : w.studentName}{' '}
                              · <span className="text-amber-300">{w.className}</span>
                            </span>
                            <span className="font-black text-amber-400">{w.skorEvolusi} 分</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* 110 - 129 Sahsiah Terpuji */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-500/40">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-black text-emerald-300">
                        🌟 优良品行表扬状 (110 – 129 分)
                      </span>
                      <span className="text-xs font-black px-2.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                        {analytics.makpTerpujiWinners.length} 人
                      </span>
                    </div>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {analytics.makpTerpujiWinners.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                          暂无学生处于 110–129 分区间
                        </p>
                      ) : (
                        analytics.makpTerpujiWinners.map((w) => (
                          <div
                            key={w.studentId}
                            className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between text-xs"
                          >
                            <span className="font-bold text-white">
                              {w.studentNameZh
                                ? `${w.studentNameZh} (${w.studentName})`
                                : w.studentName}{' '}
                              · <span className="text-emerald-300">{w.className}</span>
                            </span>
                            <span className="font-black text-emerald-400">{w.skorEvolusi} 分</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* -----------------------------------------------------------------
              SUB-TAB 4: REKOD SULIT HUKUMAN ROTAN (ONLY Guru Besar & PK HEM)
             ----------------------------------------------------------------- */}
          {adminSubTab === 'ROTAN_SULIT' && canAccessRotanConfidential && (
            <div className="bg-slate-900 border-2 border-rose-500/50 rounded-3xl p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
                <div>
                  <span className="px-2.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-xs font-black">
                    🔒 SULIT &amp; PERSENDIRIAN · 仅校长 (Guru Besar) 与学生事务副校长 (PK HEM) 专享权限
                  </span>
                  <h3 className="text-xl font-black text-white mt-1.5">
                    Rekod Sulit Hukuman Rotan (《SPI Bil. 7/2003》法定体罚与授权合规档案)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    法定硬性保护：① 严禁鞭打女学生（系统自动强拦截）；② 男生仅限手掌心或隔衣臀部轻鞭最多 3 下；③ 必须登记执行人与在场见证教师，严禁公开示众。
                  </p>
                </div>

                {onNavigateToAISetiausaha && (
                  <button
                    onClick={() =>
                      onNavigateToAISetiausaha({
                        targetTab: 'SURAT_LANTIKAN',
                        programTitle:
                          'SURAT PENURUNAN KUASA MEROTAN (LAMPIRAN A — SPI BIL. 7/2003)',
                        programDate: new Date().toISOString().slice(0, 10),
                        skasCode: '3.3.2.1',
                        recipientName: currentUserName,
                        recipientRole:
                          'Penolong Kanan Hal Ehwal Murid (PK HEM) / Guru Disiplin',
                      })
                    }
                    className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg"
                  >
                    <FileText className="w-4 h-4" />
                    <span>📜 生成《Surat Penurunan Kuasa Merotan (Lampiran A)》校长授权书</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Confidential Form */}
                <form
                  onSubmit={handleSaveRotanRecord}
                  className="lg:col-span-5 p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3.5"
                >
                  <div className="text-sm font-black text-rose-300 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" />
                    <span>新增机密体罚执行记录 (Borang Rekod Sulit)</span>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-1">
                      选择男学生 (Murid Lelaki Sahaja — 女生已被系统法定屏蔽)
                    </label>
                    <select
                      value={rotanStudentId}
                      onChange={(e) => setRotanStudentId(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    >
                      <option value="">-- 请选择男学生 (Lelaki) --</option>
                      {analytics.maleStudentsOnly.map((st) => (
                        <option key={st.studentId} value={st.studentId}>
                          [{st.className}] {st.studentNameZh ? `${st.studentNameZh} ` : ''}
                          {st.studentName} (L)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-1">
                      严重违纪代码 (Kesalahan Berat SPI Bil. 7/2003)
                    </label>
                    <select
                      value={rotanOffenseCode}
                      onChange={(e) => setRotanOffenseCode(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    >
                      {rules
                        .filter((r) => r.type === 'DEMERIT' && r.category !== 'RINGAN')
                        .map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.code} — {r.descZh} ({r.descBm})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-slate-300 block mb-1">
                        法定允许部位 (Bahagian)
                      </label>
                      <select
                        value={rotanBodyPart}
                        onChange={(e) =>
                          setRotanBodyPart(
                            e.target.value as 'TAPAK_TANGAN' | 'PUNGGUNG_BERLAPIK_PAKAIAN'
                          )
                        }
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="TAPAK_TANGAN">手掌心 (Tapak Tangan)</option>
                        <option value="PUNGGUNG_BERLAPIK_PAKAIAN">
                          隔衣臀部 (Punggung Berlapik Pakaian)
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-300 block mb-1">
                        鞭数上限 (Maksimum 3 Kali)
                      </label>
                      <select
                        value={rotanStrokes}
                        onChange={(e) =>
                          setRotanStrokes(Number(e.target.value) as 1 | 2 | 3)
                        }
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value={1}>1 下 (1 Sebatan Ringan)</option>
                        <option value={2}>2 下 (2 Sebatan Sederhana)</option>
                        <option value={3}>3 下 (3 Sebatan Maksimum)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-slate-300 block mb-1">
                        执行人 (Pelaksana: GB / Guru Diberi Kuasa)
                      </label>
                      <input
                        type="text"
                        value={rotanPelaksana}
                        onChange={(e) => setRotanPelaksana(e.target.value)}
                        required
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-300 block mb-1">
                        在场见证教师 (Guru Saksi Wajib)
                      </label>
                      <input
                        type="text"
                        value={rotanSaksi}
                        onChange={(e) => setRotanSaksi(e.target.value)}
                        placeholder="输入见证老师姓名"
                        required
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-1">
                      执行日期与跟进辅导备注
                    </label>
                    <input
                      type="date"
                      value={rotanTarikh}
                      onChange={(e) => setRotanTarikh(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white mb-2"
                    />
                    <textarea
                      value={rotanCatatan}
                      onChange={(e) => setRotanCatatan(e.target.value)}
                      rows={2}
                      placeholder="记录家长通知情况与辅导老师跟进安排..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-lg"
                  >
                    🔒 保存机密档案 (Rekod Sulit)
                  </button>
                </form>

                {/* Confidential Logs List */}
                <div className="lg:col-span-7 p-5 rounded-2xl bg-slate-950 border border-slate-800">
                  <h4 className="text-sm font-black text-white mb-3">
                    机密档案历史记录 ({rotanRecords.length} 条)
                  </h4>
                  {rotanRecords.length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-500">
                      本学年暂无《Rekod Sulit Hukuman Rotan》记录。
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-96 overflow-y-auto">
                      {rotanRecords.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-3.5 rounded-2xl bg-slate-900 border border-rose-500/30 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-black text-white">
                              {rec.studentName} ({rec.className}) · 性别: 男 (Lelaki)
                            </span>
                            <span className="font-bold text-rose-400">{rec.tarikhMasa}</span>
                          </div>
                          <div className="text-slate-300">
                            违纪原因: <span className="font-bold">{rec.offenseDesc}</span>
                          </div>
                          <div className="text-amber-300 font-bold">
                            执行部位:{' '}
                            {rec.bodyPart === 'TAPAK_TANGAN'
                              ? 'Tapak Tangan (手掌心)'
                              : 'Punggung Berlapik Pakaian (隔衣臀部)'}{' '}
                            · 鞭数: {rec.strokesCount} 下
                          </div>
                          <div className="text-slate-400">
                            执行人 (Pelaksana): {rec.pelaksanaName} · 见证教师 (Saksi):{' '}
                            {rec.saksiName}
                          </div>
                          {rec.catatanSulit && (
                            <div className="text-slate-500 italic">备注: {rec.catatanSulit}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cozy Home Living Room Pet Showcase Modal (when clicking a student's 3D pet avatar in Mod Guru) */}
      {activePetModalAccount && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border-2 border-slate-700 rounded-3xl max-w-3xl w-full p-6 md:p-7 shadow-2xl relative my-auto">
            <div className="absolute top-5 right-5 flex items-center gap-2 z-30">
              <button
                type="button"
                onClick={() => togglePetAudioMute()}
                className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-all ${
                  !audioMuted
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                {!audioMuted ? '🔊 音乐开' : '🔇 静音'}
              </button>
              <button
                type="button"
                onClick={() => setActivePetModalStudentId(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const stageInfo = resolveEvolutionStage(activePetModalAccount.skorEvolusi);
              const petSpecies =
                petsCatalog.find((p) => p.id === activePetModalAccount.petSpeciesId) ||
                petsCatalog[0];

              return (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800 pr-28">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                        {activePetModalAccount.className} · 温馨客厅 3D 萌宠家园
                      </span>
                      <h2 className="text-2xl font-black text-white mt-0.5">
                        {activePetModalAccount.studentNameZh
                          ? `${activePetModalAccount.studentNameZh} (${activePetModalAccount.studentName})`
                          : activePetModalAccount.studentName}
                      </h2>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="px-4 py-2 rounded-2xl bg-slate-800 border border-slate-700 text-center">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">
                          荣誉成长总分 (不扣减)
                        </div>
                        <div className="text-lg font-black text-emerald-400">
                          ⭐ {activePetModalAccount.skorEvolusi} 分
                        </div>
                      </div>
                      <div className="px-4 py-2 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-center">
                        <div className="text-[10px] font-bold text-amber-300 uppercase">
                          可用爱心互动币
                        </div>
                        <div className="text-lg font-black text-amber-300">
                          🪙 {formatSyiling(activePetModalAccount.syilingInteraksi)} 枚
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="my-4 flex flex-col items-center justify-center relative">
                    <Pet3DPedestalShowcase
                      pet={petSpecies}
                      skorEvolusi={activePetModalAccount.skorEvolusi}
                      isHatched={activePetModalAccount.isHatched === true}
                      hatchClicks={activePetModalAccount.hatchClicks || 0}
                      onEggTap={async (nextClicks) => {
                        try {
                          await recordStudentEggTap({
                            schoolCode: schoolCode || 'YCC3404',
                            academicYear,
                            studentId: activePetModalAccount.studentId,
                            accountId: activePetModalAccount.id,
                            hatchClicks: nextClicks,
                            accountSnapshot: activePetModalAccount,
                          });
                        } catch (err: any) {
                          notify('error', `Firestore 写入错误 (破壳点击 ${nextClicks}/3): ${err?.message || '保存失败'}`);
                        }
                      }}
                      onHatchComplete={async () => {
                        setPetSpeechBubble({
                          zh: `🎉 破壳孵化成功！你好呀，我是你的专属萌宠「${petSpecies.nameZh}」，让我们一起“点燃梦想，共创辉煌”！`,
                          bm: `🎉 Berjaya menetas! Hai, saya ${petSpecies.nameBm}, mari kita mengamalkan sahsiah terpuji bersama-sama!`,
                        });
                        try {
                          await completeStudentPetHatching({
                            schoolCode: schoolCode || 'YCC3404',
                            academicYear,
                            studentId: activePetModalAccount.studentId,
                            accountId: activePetModalAccount.id,
                            accountSnapshot: activePetModalAccount,
                          });
                        } catch (err: any) {
                          notify('error', `Firestore 写入错误 (破壳完成): ${err?.message || '保存失败'}`);
                        }
                      }}
                      activeInteractionType={activeInteractionType}
                      interactionTriggerKey={interactionTriggerKey}
                      onSpeechUpdate={(msg) => setPetSpeechBubble(msg)}
                    />

                    <div className="mt-3 text-center">
                      <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-amber-300">
                        <img
                          src={getPetImageUrl(petSpecies, stageInfo.stage)}
                          alt={petSpecies.nameZh}
                          onError={(e) => {
                            e.currentTarget.src = getPetStage1FallbackUrl(petSpecies);
                          }}
                          className="w-5 h-5 object-contain"
                        />
                        <span>
                          {petSpecies.nameZh} ({petSpecies.nameBm})
                        </span>
                        <span>·</span>
                        <span>
                          阶段 {stageInfo.stage}/10：{stageInfo.titleZh} ({stageInfo.titleBm})
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-xs font-bold text-slate-400">
                        {activePetModalAccount.isHatched !== true
                          ? '👆 请连续点击上方 3D 神秘宠物蛋 3 次完成破壳孵化，或点击右侧更换萌宠：'
                          : '👆 点击 3D 萌宠或下方按钮互动（仅消耗爱心币，不扣成长分）：'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowPetPickerModal(!showPetPickerModal)}
                        className="text-xs font-bold text-amber-400 hover:underline"
                      >
                        {showPetPickerModal ? '收起63种萌宠图鉴' : '🔄 更换63种萌宠伙伴'}
                      </button>
                    </div>

                    {showPetPickerModal ? (
                      <div className="max-h-64 overflow-y-auto grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5 p-3 rounded-2xl bg-slate-950 border border-slate-800">
                        {petsCatalog.map((pet) => (
                          <button
                            key={pet.id}
                            type="button"
                            onClick={async () => {
                              ensureBgmStartedOnInteraction();
                              try {
                                await changeStudentPetSpecies({
                                  schoolCode: schoolCode || 'YCC3404',
                                  academicYear,
                                  studentId: activePetModalAccount.studentId,
                                  petSpeciesId: pet.id,
                                  accountSnapshot: activePetModalAccount,
                                });
                                setPetSpeechBubble(null);
                                setShowPetPickerModal(false);
                                notify(
                                  'success',
                                  '🥚 已领养新萌宠蛋！请连续点击蛋壳 3 次孵化你的专属萌宠！'
                                );
                              } catch (err: any) {
                                notify('error', `Firestore 写入错误 (更换萌宠): ${err?.message || '切换失败'}`);
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-center transition-all flex flex-col items-center ${
                              pet.id === activePetModalAccount.petSpeciesId
                                ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-black shadow-md'
                                : 'bg-slate-900 border-slate-800 hover:border-amber-400/50 text-slate-300'
                            }`}
                          >
                            <img
                              src={getPetImageUrl(pet, stageInfo.stage)}
                              alt={pet.nameZh}
                              onError={(e) => {
                                e.currentTarget.src = getPetStage1FallbackUrl(pet);
                              }}
                              className="w-12 h-12 object-contain drop-shadow"
                            />
                            <div className="text-xs font-bold truncate w-full mt-1">
                              {pet.nameZh}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate w-full">
                              {pet.nameBm}
                            </div>
                          </button>
                        ))}
                      </div>
                    ) : stageInfo.isLowEnergy ? (
                      <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/40 text-center">
                        <p className="font-black text-rose-300 text-sm">
                          ⚡ 能量不足，请努力赚分唤醒（当前 &lt; 80 分，暂停互动）
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-5 gap-2.5">
                        {PET_INTERACTIONS_5.map((inter) => {
                          const isHatchedNow = activePetModalAccount.isHatched === true;
                          const canAfford =
                            isHatchedNow &&
                            activePetModalAccount.syilingInteraksi >= inter.coinCost;
                          return (
                            <button
                              key={inter.id}
                              type="button"
                              disabled={!canAfford || submitting}
                              onClick={async () => {
                                ensureBgmStartedOnInteraction();
                                setSubmitting(true);
                                try {
                                  const res = await executePetInteraction({
                                    account: activePetModalAccount,
                                    schoolCode,
                                    academicYear,
                                    studentId: activePetModalAccount.studentId,
                                    interactionId: inter.id as PetInteractionId,
                                  });
                                  playInteractionSfx(inter.id);
                                  setActiveInteractionType(inter.id);
                                  setInteractionTriggerKey((k) => k + 1);
                                  setPetSpeechBubble({ bm: res.speechBm, zh: res.speechZh });
                                } catch (err: any) {
                                  notify('error', err?.message || '互动失败');
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              className={`p-3 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-all ${
                                canAfford
                                  ? 'bg-slate-800 hover:bg-amber-500/20 border-slate-700 hover:border-amber-400 text-white active:scale-95'
                                  : 'bg-slate-900/40 border-slate-800/60 text-slate-600 cursor-not-allowed'
                              }`}
                            >
                              <span className="text-2xl">{inter.emoji}</span>
                              <span className="font-black text-xs">{inter.labelZh}</span>
                              <span className="text-[10px] text-slate-400">{inter.labelBm}</span>
                              <span
                                className={`mt-1 px-2 py-0.5 rounded text-[11px] font-black ${
                                  canAfford
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-slate-800 text-slate-500'
                                }`}
                              >
                                🪙 {inter.coinCost} 币
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
export default SahsiahTamanHaiwanView;
