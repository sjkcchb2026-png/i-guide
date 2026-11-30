import React, { useState, useEffect, useRef, useMemo } from 'react';
import { collection, query, where, onSnapshot, orderBy, limit } from 'firebase/firestore';
import {
  signInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
} from 'firebase/auth';
import { auth, db } from '../../firebase';
import {
  PET_CATALOG_63,
  usePetsManifest,
  PET_INTERACTIONS_5,
  PetStageAvatar,
  Pet3DPedestalShowcase,
  resolveEvolutionStage,
  getPetImageUrl,
  getPetStage1FallbackUrl,
  DEFAULT_SPI_MERIT_DEMERIT_RULES,
  MeritDemeritRule,
  PetInteractionId,
  PetInteractionType,
} from '../../utils/sahsiahRulesAndPetsCatalog';
import {
  SahsiahStudentAccount,
  SahsiahTransaction,
  subscribeUnifiedSahsiahRoster,
  normalizeSahsiahClassName,
  applySahsiahMeritDemerit,
  executePetInteraction,
  triggerWholeClassCelebration,
  changeStudentPetSpecies,
  recordStudentEggTap,
  completeStudentPetHatching,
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
  stopPetGardenBgm,
} from '../../utils/petAudio';
import {
  Lock,
  Unlock,
  PartyPopper,
  Sparkles,
  Crown,
  Volume2,
  LogOut,
  X,
  CheckCircle2,
  RefreshCw,
  Clock,
  Star,
} from 'lucide-react';

interface PortalKelasTVViewProps {
  schoolCode: string;
  initialClassName: string;
  onLogout: () => void;
  embeddedMode?: boolean;
  onCloseEmbedded?: () => void;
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

export const PortalKelasTVView: React.FC<PortalKelasTVViewProps> = ({
  schoolCode,
  initialClassName,
  onLogout,
  embeddedMode = false,
  onCloseEmbedded,
}) => {
  const petsCatalog = usePetsManifest();
  const [selectedClass, setSelectedClass] = useState<string>(initialClassName || 'Tahun 1');
  const [academicYear] = useState<string>(getCurrentAcademicYear());
  const [accounts, setAccounts] = useState<SahsiahStudentAccount[]>([]);
  const [meritRules, setMeritRules] = useState<MeritDemeritRule[]>(
    DEFAULT_SPI_MERIT_DEMERIT_RULES.filter((r) => r.type === 'MERIT')
  );
  const [loading, setLoading] = useState<boolean>(true);

  // Web Audio BGM Mute State
  const [audioMuted, setAudioMuted] = useState<boolean>(isPetAudioMuted());
  const [firestoreErrorBanner, setFirestoreErrorBanner] = useState<string | null>(null);

  // Ensure Portal Kelas (TV Kelas) always has an active restricted anonymous Firebase Auth session for Firestore read/write
  useEffect(() => {
    if (embeddedMode) return;
    let cancelled = false;
    const ensureTvAuthSession = async () => {
      if (auth.currentUser) return;
      try {
        await signInAnonymously(auth);
      } catch (finalErr: any) {
        if (!cancelled) {
          setFirestoreErrorBanner(
            `Firebase Auth 匿名终端会话初始化失败: ${finalErr?.message || '请重新从 Portal Kelas 登录'}`
          );
        }
      }
    };
    ensureTvAuthSession();
    return () => {
      cancelled = true;
    };
  }, [schoolCode, embeddedMode]);

  useEffect(() => {
    const unsubMute = subscribePetAudioMute((muted) => setAudioMuted(muted));
    return () => {
      unsubMute();
      stopPetGardenBgm();
    };
  }, []);

  // Teacher PIN Unlock state (auto-locks after 60s inactivity or after submit)
  const [isTeacherUnlocked, setIsTeacherUnlocked] = useState<boolean>(false);
  const [unlockSecondsLeft, setUnlockSecondsLeft] = useState<number>(0);
  const [showPinModal, setShowPinModal] = useState<'MERIT' | 'CELEBRATE' | null>(null);
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string>('');

  // Teacher Quick Merit Modal on TV
  const [showTeacherMeritModal, setShowTeacherMeritModal] = useState<boolean>(false);
  const [selectedStudentIdsForMerit, setSelectedStudentIdsForMerit] = useState<string[]>([]);
  const [selectedMeritRuleCode, setSelectedMeritRuleCode] = useState<string>('M-02');
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  // Student Pet Interaction Modal
  const [activeStudentAccount, setActiveStudentAccount] = useState<SahsiahStudentAccount | null>(null);
  const [activeInteractionType, setActiveInteractionType] = useState<PetInteractionType | null>(null);
  const [interactionTriggerKey, setInteractionTriggerKey] = useState<number>(0);
  const [speechBubble, setSpeechBubble] = useState<{ bm: string; zh: string } | null>(null);
  const [showPetPicker, setShowPetPicker] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string>('');

  // Real-time Class Celebration Banner (triggers within 1s when teacher awards points on phone or TV)
  const [liveBanner, setLiveBanner] = useState<{
    id: string;
    studentName: string;
    ruleDescZh: string;
    ruleDescBm: string;
    pointsDelta: number;
    coinsDelta: number;
  } | null>(null);
  const seenTxIdsRef = useRef<Set<string>>(new Set());
  const initialTxLoadDoneRef = useRef<boolean>(false);
  const lastActivityRef = useRef<number>(Date.now());

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 4200);
  };

  // Auto-lock timer (60 seconds inactivity)
  useEffect(() => {
    if (!isTeacherUnlocked) {
      setUnlockSecondsLeft(0);
      return;
    }
    lastActivityRef.current = Date.now();
    setUnlockSecondsLeft(60);

    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - lastActivityRef.current) / 1000);
      const remaining = Math.max(0, 60 - elapsed);
      setUnlockSecondsLeft(remaining);
      if (remaining <= 0) {
        setIsTeacherUnlocked(false);
        setShowTeacherMeritModal(false);
        showToast('🔒 已超时 60 秒无操作，教师加分面板已自动上锁');
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isTeacherUnlocked]);

  const touchTeacherActivity = () => {
    if (isTeacherUnlocked) {
      lastActivityRef.current = Date.now();
      setUnlockSecondsLeft(60);
    }
  };

  // Load active Merit rules from Firestore
  useEffect(() => {
    const qRules = query(
      collection(db, 'merit_demerit_rules'),
      where('schoolCode', '==', schoolCode)
    );
    const unsub = onSnapshot(
      qRules,
      (snap) => {
        if (!snap.empty) {
          const loaded = snap.docs
            .map((d) => d.data() as MeritDemeritRule)
            .filter((r) => r.type === 'MERIT' && r.isActive !== false)
            .sort((a, b) => a.code.localeCompare(b.code));
          if (loaded.length > 0) {
            setMeritRules(loaded);
          }
        }
      },
      () => {
        // Fallback to default SPI Bil. 7/2003 merit rules
      }
    );
    return () => unsub();
  }, [schoolCode]);

  const [allSchoolAccounts, setAllSchoolAccounts] = useState<SahsiahStudentAccount[]>([]);

  // Real-time Unified Roster Subscriber (in restricted TV Kelas mode, never touches student_master, personnel, uasa_results, or mysg_catalog)
  useEffect(() => {
    setLoading(true);
    const unsub = subscribeUnifiedSahsiahRoster({
      schoolCode,
      academicYear,
      restrictedTvMode: !embeddedMode,
      onUpdate: (mergedList) => {
        setAllSchoolAccounts(mergedList);
        setLoading(false);
      },
    });
    return () => unsub();
  }, [schoolCode, academicYear, embeddedMode]);

  // Filter accounts for the selected class
  useEffect(() => {
    const filtered = allSchoolAccounts
      .filter((a) => normalizeSahsiahClassName(a).toLowerCase() === selectedClass.toLowerCase())
      .sort((a, b) => b.skorEvolusi - a.skorEvolusi || a.studentName.localeCompare(b.studentName));
    setAccounts(filtered);

    setActiveStudentAccount((prev) => {
      if (!prev) return null;
      const updated = filtered.find((item) => item.studentId === prev.studentId);
      return updated || prev;
    });
  }, [allSchoolAccounts, selectedClass]);

  // Real-time listener for positive merit / celebration events (<1s TV pop-up)
  useEffect(() => {
    initialTxLoadDoneRef.current = false;
    seenTxIdsRef.current.clear();

    const qTx = query(
      collection(db, 'sahsiah_transactions'),
      where('schoolCode', '==', schoolCode),
      where('className', '==', selectedClass),
      orderBy('createdAt', 'desc'),
      limit(10)
    );

    const unsubTx = onSnapshot(
      qTx,
      (snap) => {
        if (!initialTxLoadDoneRef.current) {
          snap.docs.forEach((d) => seenTxIdsRef.current.add(d.id));
          initialTxLoadDoneRef.current = true;
          return;
        }
        snap.docChanges().forEach((change) => {
          if (change.type === 'added' && !seenTxIdsRef.current.has(change.doc.id)) {
            seenTxIdsRef.current.add(change.doc.id);
            const data = change.doc.data() as SahsiahTransaction;
            // Privacy guard on Classroom TV: NEVER display demerit/violation alerts on Classroom TV
            if (
              data.actionType === 'MERIT' ||
              data.actionType === 'CLASS_CELEBRATION' ||
              data.actionType === 'AUTO_ACADEMIC' ||
              data.actionType === 'AUTO_KOKO' ||
              data.actionType === 'AUTO_SIJIL' ||
              data.actionType === 'REHAB_3WEEKS'
            ) {
              playEvolutionLevelUpSfx();
              setLiveBanner({
                id: change.doc.id,
                studentName: data.studentName,
                ruleDescZh: data.ruleDescZh || data.ruleDescBm || data.titleZh,
                ruleDescBm: data.ruleDescBm || data.titleMs,
                pointsDelta: data.pointsDelta,
                coinsDelta: data.coinsDelta,
              });
              setTimeout(() => {
                setLiveBanner((curr) => (curr?.id === change.doc.id ? null : curr));
              }, 7000);
            }
          }
        });
      },
      () => {
        // Ignore index fallback warnings
      }
    );

    return () => unsubTx();
  }, [schoolCode, selectedClass]);

  // Verify PIN 12345678
  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() !== '12345678') {
      setPinError('密码错误（默认教师解锁密码为 12345678）');
      return;
    }
    const targetMode = showPinModal;
    setPinInput('');
    setPinError('');
    setShowPinModal(null);
    setIsTeacherUnlocked(true);

    if (targetMode === 'MERIT') {
      setShowTeacherMeritModal(true);
    } else if (targetMode === 'CELEBRATE') {
      handleExecuteWholeClassCelebration();
    }
  };

  // Whole Class Celebration (+0.5 Love Coin to everyone in class, auto re-lock after completion)
  const handleExecuteWholeClassCelebration = async () => {
    if (submittingAction) return;
    ensureBgmStartedOnInteraction();
    setSubmittingAction(true);
    try {
      const accMap = new Map<string, SahsiahStudentAccount>();
      accounts.forEach((a) => accMap.set(a.studentId, a));
      const count = await triggerWholeClassCelebration({
        schoolCode,
        academicYear,
        className: selectedClass,
        students: accounts.map((a) => ({
          studentId: a.studentId,
          studentName: a.studentName,
          noKp: a.noKp,
          className: a.className,
          gender: a.gender,
        })),
        accountsMap: accMap,
        recordedByUid: 'TV_KELAS_GURU',
        recordedByName: `Guru Kelas (${selectedClass})`,
        reasonZh: '🎉 全班集体庆祝奖励（全班每人 +0.5 爱心币）',
      });
      playEvolutionLevelUpSfx();
      setLiveBanner({
        id: `CELEB_${Date.now()}`,
        studentName: `Seluruh Kelas ${selectedClass} (${count} Murid)`,
        ruleDescZh: '🎉 全班集体庆祝！全班同学每人获赠 +0.5 枚爱心互动币！',
        ruleDescBm: 'Sambutan Seluruh Kelas! Setiap murid menerima +0.5 Syiling Kasih!',
        pointsDelta: 0,
        coinsDelta: 0.5,
      });
      // Immediately re-lock after submission as required
      setIsTeacherUnlocked(false);
      setFirestoreErrorBanner(null);
      showToast(`🎉 全班 ${count} 位同学每人已获赠 +0.5 枚爱心币！面板已自动重新上锁`);
    } catch (err: any) {
      const msg = err?.message || '全班奖励发送失败';
      setFirestoreErrorBanner(`Firestore 写入错误 (全班庆祝): ${msg}`);
      showToast(msg);
    } finally {
      setSubmittingAction(false);
    }
  };

  // Teacher Rapid Merit Submit from TV (auto re-locks immediately after submission)
  const handleTeacherMeritSubmit = async () => {
    touchTeacherActivity();
    ensureBgmStartedOnInteraction();
    const rule = meritRules.find((r) => r.code === selectedMeritRuleCode) || meritRules[0];
    if (!rule || selectedStudentIdsForMerit.length === 0) {
      showToast('请至少勾选 1 位学生并选择加分项');
      return;
    }

    setSubmittingAction(true);
    try {
      const targets = accounts.filter((a) => selectedStudentIdsForMerit.includes(a.studentId));
      for (const target of targets) {
        await applySahsiahMeritDemerit({
          schoolCode,
          academicYear,
          studentId: target.studentId,
          studentName: target.studentName,
          studentNameZh: target.studentNameZh,
          className: selectedClass,
          gender: target.gender,
          rule,
          recordedByUid: 'TV_KELAS_GURU',
          recordedByName: `Guru (${selectedClass} TV)`,
          notes: 'Rekod Pantas TV Kelas',
        });
      }
      playEvolutionLevelUpSfx();
      setSelectedStudentIdsForMerit([]);
      setShowTeacherMeritModal(false);
      // Immediately lock after submit per security spec
      setIsTeacherUnlocked(false);
      setFirestoreErrorBanner(null);
      showToast(`✅ 已为 ${targets.length} 位学生加分并派发爱心币！面板已自动重新上锁`);
    } catch (err: any) {
      const msg = err?.message || '加分提交失败';
      setFirestoreErrorBanner(`Firestore 写入错误 (老师加分): ${msg}`);
      showToast(msg);
    } finally {
      setSubmittingAction(false);
    }
  };

  // Student Pet Interaction handler (never deducts skorEvolusi, only spends syilingInteraksi)
  const handleStudentPetInteraction = async (interactionId: PetInteractionId) => {
    if (!activeStudentAccount || submittingAction) return;
    ensureBgmStartedOnInteraction();

    if (activeStudentAccount.isHatched !== true) {
      showToast('🥚 请先在 3D 展示台连续点击蛋壳 3 次孵化你的专属萌宠！');
      return;
    }

    const stageInfo = resolveEvolutionStage(activeStudentAccount.skorEvolusi);
    if (stageInfo.isLowEnergy || activeStudentAccount.skorEvolusi < 80) {
      showToast('⚡ 能量不足，请努力赚分唤醒（需恢复至 ≥ 80 分后方可互动）！');
      return;
    }

    const prevStage = stageInfo.stage;
    setSubmittingAction(true);
    try {
      const res = await executePetInteraction({
        account: activeStudentAccount,
        schoolCode,
        academicYear,
        studentId: activeStudentAccount.studentId,
        interactionId,
      });
      playInteractionSfx(interactionId);
      setActiveInteractionType(interactionId);
      setInteractionTriggerKey((k) => k + 1);
      setSpeechBubble({ bm: res.speechBm, zh: res.speechZh });

      const newStage = resolveEvolutionStage(activeStudentAccount.skorEvolusi).stage;
      if (newStage > prevStage) {
        setTimeout(() => playEvolutionLevelUpSfx(), 300);
      }
      setFirestoreErrorBanner(null);
    } catch (err: any) {
      const msg = err?.message || '互动失败';
      setFirestoreErrorBanner(`Firestore 写入错误 (萌宠互动): ${msg}`);
      showToast(msg);
    } finally {
      setSubmittingAction(false);
    }
  };

  // Real-time persistence for each tap (1..3) on the egg
  const handleEggTapPersist = async (nextClicks: number) => {
    if (!activeStudentAccount) return;
    const isNowHatched = nextClicks >= 3;
    setActiveStudentAccount((prev) =>
      prev ? { ...prev, hatchClicks: nextClicks, isHatched: isNowHatched } : null
    );
    try {
      await recordStudentEggTap({
        schoolCode: schoolCode || 'YCC3404',
        academicYear,
        studentId: activeStudentAccount.studentId,
        accountId: activeStudentAccount.id,
        hatchClicks: nextClicks,
        accountSnapshot: activeStudentAccount,
      });
      setFirestoreErrorBanner(null);
    } catch (err: any) {
      const msg = err?.message || '破壳进度保存失败';
      setFirestoreErrorBanner(`Firestore 写入错误 (破壳点击 ${nextClicks}/3): ${msg}`);
      showToast(msg);
    }
  };

  // Complete 3-tap egg hatching ritual
  const handleHatchComplete = async () => {
    if (!activeStudentAccount) return;
    const petSpecies =
      petsCatalog.find((p) => p.id === activeStudentAccount.petSpeciesId) || petsCatalog[0];
    setActiveStudentAccount((prev) =>
      prev ? { ...prev, hatchClicks: 3, isHatched: true } : null
    );
    setSpeechBubble({
      zh: `🎉 破壳孵化成功！你好呀，我是你的专属萌宠「${petSpecies.nameZh}」，让我们一起“点燃梦想，共创辉煌”！`,
      bm: `🎉 Berjaya menetas! Hai, saya ${petSpecies.nameBm}, mari kita mengamalkan sahsiah terpuji bersama-sama!`,
    });
    showToast(`✨ 恭喜！${activeStudentAccount.studentName} 的专属萌宠「${petSpecies.nameZh}」已破壳诞生！`);
    try {
      await completeStudentPetHatching({
        schoolCode: schoolCode || 'YCC3404',
        academicYear,
        studentId: activeStudentAccount.studentId,
        accountId: activeStudentAccount.id,
        accountSnapshot: activeStudentAccount,
      });
      setFirestoreErrorBanner(null);
    } catch (err: any) {
      const msg = err?.message || '破壳状态写入云端失败';
      setFirestoreErrorBanner(`Firestore 写入错误 (破壳完成): ${msg}`);
      showToast(msg);
    }
  };

  // Change student pet species (resets isHatched to false so student enjoys 3-tap egg hatching ritual)
  const handleSelectNewPetSpecies = async (petId: string) => {
    if (!activeStudentAccount) return;
    ensureBgmStartedOnInteraction();
    try {
      await changeStudentPetSpecies({
        schoolCode: schoolCode || 'YCC3404',
        academicYear,
        studentId: activeStudentAccount.studentId,
        petSpeciesId: petId,
        accountSnapshot: activeStudentAccount,
      });
      setActiveStudentAccount((prev) =>
        prev ? { ...prev, petSpeciesId: petId, hatchClicks: 0, isHatched: false } : null
      );
      setSpeechBubble(null);
      setShowPetPicker(false);
      setFirestoreErrorBanner(null);
      showToast('🥚 已领养新萌宠蛋！请连续点击蛋壳 3 次孵化你的专属萌宠！');
    } catch (err: any) {
      const msg = err?.message || '切换萌宠失败';
      setFirestoreErrorBanner(`Firestore 写入错误 (更换萌宠): ${msg}`);
      showToast(msg);
    }
  };

  const classStats = useMemo(() => {
    const totalStudents = accounts.length;
    const totalCoins = accounts.reduce((acc, a) => acc + (a.syilingInteraksi || 0), 0);
    const avgScore =
      totalStudents > 0
        ? Math.round(accounts.reduce((acc, a) => acc + (a.skorEvolusi || 80), 0) / totalStudents)
        : 80;
    const crownCount = accounts.filter((a) => (a.skorEvolusi || 80) >= 130).length;
    return { totalStudents, totalCoins, avgScore, crownCount };
  }, [accounts]);

  const headerMascotPet = petsCatalog[0] || PET_CATALOG_63[0];

  return (
    <div
      onClick={() => ensureBgmStartedOnInteraction()}
      className="min-h-screen bg-slate-950 text-white flex flex-col select-none overflow-x-hidden"
    >
      {/* Top TV Header Bar — NO system navigation, NO grades, NO demerit logs */}
      <header className="bg-slate-900/95 border-b border-slate-800 px-6 py-4 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500/25 to-orange-600/25 border border-amber-400/50 flex items-center justify-center shadow-lg shadow-amber-500/20 overflow-hidden p-1">
            <img
              src={getPetImageUrl(headerMascotPet, 10)}
              alt={headerMascotPet.nameZh}
              onError={(e) => {
                e.currentTarget.src = getPetStage1FallbackUrl(headerMascotPet);
              }}
              className="w-full h-full object-contain drop-shadow"
            />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-bold uppercase tracking-widest px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                📺 Portal Kelas (TV Kelas) · Tahun {academicYear}
              </span>
              <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                63 种 3D 萌宠实时同步 (&lt;1s)
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-black tracking-tight text-white mt-0.5">
              Taman Haiwan Sahsiah Kelas · 班级品行 3D 萌宠乐园
            </h1>
          </div>
        </div>

        {/* Class Switcher + Class Summary Counters + BGM Toggle */}
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="bg-slate-800 border border-slate-700 text-white font-bold text-sm rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-amber-400"
          >
            {ALL_CLASSES.map((cls) => {
              const cnt = allSchoolAccounts.filter(
                (a) => normalizeSahsiahClassName(a).toLowerCase() === cls.toLowerCase()
              ).length;
              return (
                <option key={cls} value={cls}>
                  🏫 {cls} ({cnt} 人)
                </option>
              );
            })}
          </select>

          <div className="hidden xl:flex items-center gap-4 bg-slate-800/90 border border-slate-700/80 rounded-xl px-4 py-2 text-xs">
            <div>
              <span className="text-slate-400">全班人数:</span>{' '}
              <span className="font-black text-white text-sm">{classStats.totalStudents}</span>
            </div>
            <div className="h-4 w-px bg-slate-700" />
            <div>
              <span className="text-slate-400">班级平均品行分:</span>{' '}
              <span className="font-black text-emerald-400 text-sm">{classStats.avgScore} 分</span>
            </div>
            <div className="h-4 w-px bg-slate-700" />
            <div>
              <span className="text-slate-400">Lv.10 皇冠神兽 (≥130分):</span>{' '}
              <span className="font-black text-amber-400 text-sm">{classStats.crownCount} 只</span>
            </div>
          </div>

          {/* Prominent BGM Music On / Mute Toggle Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePetAudioMute();
            }}
            className={`px-3.5 py-2.5 rounded-xl font-black text-xs flex items-center gap-1.5 border transition-all ${
              !audioMuted
                ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-lg shadow-amber-500/10'
                : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
            }`}
            title="切换宠物园轻快八音盒背景音乐与音效"
          >
            <span>{!audioMuted ? '🔊 音乐开' : '🔇 静音'}</span>
          </button>

          {/* Teacher Locked / Unlocked Action Buttons */}
          {isTeacherUnlocked && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
              <Clock className="w-3.5 h-3.5" />
              <span>{unlockSecondsLeft}s 后自动上锁</span>
            </div>
          )}

          <button
            onClick={() => {
              if (isTeacherUnlocked) {
                touchTeacherActivity();
                setShowTeacherMeritModal(true);
              } else {
                setShowPinModal('MERIT');
                setPinInput('');
                setPinError('');
              }
            }}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 transition-all shadow-lg ${
              isTeacherUnlocked
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/25'
                : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40'
            }`}
          >
            {isTeacherUnlocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>🔒 老师加分 / 奖爱心币</span>
          </button>

          <button
            onClick={() => {
              if (isTeacherUnlocked) {
                handleExecuteWholeClassCelebration();
              } else {
                setShowPinModal('CELEBRATE');
                setPinInput('');
                setPinError('');
              }
            }}
            disabled={submittingAction}
            className="px-4 py-2.5 rounded-xl font-bold text-sm bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-slate-950 flex items-center gap-2 shadow-lg shadow-amber-500/25 transition-all"
          >
            <PartyPopper className="w-4 h-4" />
            <span>🎉 全班集体庆祝 (+0.5 爱心币)</span>
          </button>

          {embeddedMode && onCloseEmbedded ? (
            <button
              onClick={onCloseEmbedded}
              className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700"
            >
              <X className="w-4 h-4" />
              <span>返回 HEM 后台</span>
            </button>
          ) : (
            <button
              onClick={onLogout}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-rose-950/80 hover:text-rose-300 text-slate-400 border border-slate-700 transition-colors"
              title="退出班级电视端"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Prominent Top Red Error Banner for Firestore Write Diagnostics */}
      {firestoreErrorBanner && (
        <div className="mx-6 mt-4 p-4 rounded-2xl bg-rose-600 border-2 border-rose-300 text-white shadow-2xl flex items-center justify-between z-50">
          <div className="font-black text-sm">
            🚨 {firestoreErrorBanner}
          </div>
          <button
            type="button"
            onClick={() => setFirestoreErrorBanner(null)}
            className="px-3 py-1 rounded-lg bg-rose-900/70 hover:bg-rose-900 text-xs font-bold"
          >
            关闭
          </button>
        </div>
      )}

      {/* Real-time Live Celebration Overlay Banner (<1s after phone/TV reward) */}
      {liveBanner && (
        <div className="mx-6 mt-4 p-4 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-slate-950 shadow-2xl flex items-center justify-between animate-bounce">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-white/90 flex items-center justify-center text-2xl shadow">
              🎊
            </div>
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-slate-900">
                ⚡ REAL-TIME MERIT BROADCAST · 实时品行表扬广播
              </div>
              <div className="text-lg md:text-xl font-black text-slate-950">
                🌟 恭喜 {liveBanner.studentName}！{liveBanner.ruleDescZh}
              </div>
              <div className="text-xs font-bold text-slate-900">{liveBanner.ruleDescBm}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {liveBanner.pointsDelta > 0 && (
              <div className="px-4 py-2 rounded-xl bg-slate-950 text-emerald-400 font-black text-base">
                +{liveBanner.pointsDelta} 成长分
              </div>
            )}
            {liveBanner.coinsDelta > 0 && (
              <div className="px-4 py-2 rounded-xl bg-slate-950 text-amber-300 font-black text-base">
                +{formatSyiling(liveBanner.coinsDelta)} 🪙 爱心币
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast message */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 border-2 border-amber-400 text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 font-bold text-sm">
          <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Main Pet Garden Grid */}
      <main className="flex-1 p-6">
        {loading ? (
          <div className="h-96 flex flex-col items-center justify-center gap-3 text-slate-400">
            <RefreshCw className="w-8 h-8 animate-spin text-amber-400" />
            <p className="font-bold">正在加载 {selectedClass} 班级 3D 萌宠乐园...</p>
          </div>
        ) : accounts.length === 0 ? (
          <div className="max-w-xl mx-auto my-16 p-8 rounded-3xl bg-slate-900 border border-slate-800 text-center">
            <img
              src={getPetImageUrl(headerMascotPet, 1)}
              alt={headerMascotPet.nameZh}
              onError={(e) => {
                e.currentTarget.src = getPetStage1FallbackUrl(headerMascotPet);
              }}
              className="w-24 h-24 mx-auto mb-3 object-contain drop-shadow-lg"
            />
            <h2 className="text-lg font-black text-white">
              {selectedClass} 暂未检测到学生名册
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              请先在 Master Data 或 APDM 学生名册中导入 {selectedClass} 学生，系统将自动为每位学生发放初始 80 成长分（Lv.1）与 2 枚见面礼爱心币。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {accounts.map((acc, index) => {
              const stageInfo = resolveEvolutionStage(acc.skorEvolusi);
              const petSpecies =
                petsCatalog.find((p) => p.id === acc.petSpeciesId) || petsCatalog[0];

              return (
                <button
                  key={acc.studentId}
                  onClick={() => {
                    ensureBgmStartedOnInteraction();
                    setActiveStudentAccount(acc);
                    setActiveInteractionType(null);
                    setSpeechBubble(null);
                    setShowPetPicker(false);
                  }}
                  className={`group relative rounded-2xl p-4 text-left transition-all duration-200 border flex flex-col items-center ${
                    stageInfo.stage === 10
                      ? 'bg-gradient-to-b from-amber-950/60 via-slate-900 to-slate-900 border-amber-400/70 hover:scale-[1.03] shadow-lg shadow-amber-500/10'
                      : stageInfo.isLowEnergy
                      ? 'bg-slate-900/60 border-rose-500/40 opacity-90 hover:opacity-100'
                      : 'bg-slate-900/90 border-slate-800 hover:border-amber-400/60 hover:scale-[1.02]'
                  }`}
                >
                  {/* Rank / Stage Pill */}
                  <div className="w-full flex items-center justify-between mb-2">
                    <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                      #{index + 1} · Lv.{stageInfo.stage}
                    </span>
                    <span className="text-xs font-black px-2.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                      🪙 {formatSyiling(acc.syilingInteraksi)}
                    </span>
                  </div>

                  {/* Open 3D Pet Stage Avatar */}
                  <div className="my-1 relative">
                    <PetStageAvatar
                      pet={petSpecies}
                      skorEvolusi={acc.skorEvolusi}
                      size="md"
                    />
                    {stageInfo.stage === 10 && (
                      <div className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg">
                        <Crown className="w-4 h-4" />
                      </div>
                    )}
                    {acc.isHatched !== true && (
                      <span className="absolute -top-1.5 -left-2 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black shadow">
                        🥚 待破壳
                      </span>
                    )}
                  </div>

                  {/* Student Name & Real 3D Pet Thumbnail Label */}
                  <div className="mt-2 text-center w-full">
                    <div className="font-black text-sm text-white truncate">
                      {acc.studentNameZh ? `${acc.studentNameZh} ${acc.studentName}` : acc.studentName}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5 flex items-center justify-center gap-1">
                      <img
                        src={getPetImageUrl(petSpecies, stageInfo.stage)}
                        alt={petSpecies.nameZh}
                        onError={(e) => {
                          e.currentTarget.src = getPetStage1FallbackUrl(petSpecies);
                        }}
                        className="w-4 h-4 object-contain inline-block shrink-0"
                      />
                      <span className="truncate">
                        {petSpecies.nameZh} · {stageInfo.titleZh}
                      </span>
                    </div>
                  </div>

                  {/* Dual-Track Score Bar */}
                  <div className="w-full mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-semibold">荣誉成长分</span>
                    <span
                      className={`font-black ${
                        acc.skorEvolusi >= 130
                          ? 'text-amber-400'
                          : acc.skorEvolusi < 80
                          ? 'text-rose-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {acc.skorEvolusi} 分
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Student Pet Interaction Full Modal (Cozy Home Living Room Stage + 3-Tap Hatching Ritual) */}
      {activeStudentAccount && (
        <div className="fixed inset-0 z-40 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border-2 border-slate-700 rounded-3xl max-w-3xl w-full p-6 md:p-7 shadow-2xl relative my-auto">
            {/* Top-Right Controls: BGM Toggle + Close Modal */}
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
                onClick={() => setActiveStudentAccount(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const stageInfo = resolveEvolutionStage(activeStudentAccount.skorEvolusi);
              const petSpecies =
                petsCatalog.find((p) => p.id === activeStudentAccount.petSpeciesId) ||
                petsCatalog[0];

              return (
                <div>
                  {/* Header info */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800 pr-28">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                        {activeStudentAccount.className} · 温馨客厅 3D 萌宠家园
                      </span>
                      <h2 className="text-2xl font-black text-white mt-0.5">
                        {activeStudentAccount.studentNameZh
                          ? `${activeStudentAccount.studentNameZh} (${activeStudentAccount.studentName})`
                          : activeStudentAccount.studentName}
                      </h2>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="px-4 py-2 rounded-2xl bg-slate-800 border border-slate-700 text-center">
                        <div className="text-[10px] font-bold text-slate-400 uppercase">
                          荣誉成长总分 (不扣减)
                        </div>
                        <div className="text-lg font-black text-emerald-400">
                          ⭐ {activeStudentAccount.skorEvolusi} 分
                        </div>
                      </div>
                      <div className="px-4 py-2 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-center">
                        <div className="text-[10px] font-bold text-amber-300 uppercase">
                          可用爱心互动币
                        </div>
                        <div className="text-lg font-black text-amber-300">
                          🪙 {formatSyiling(activeStudentAccount.syilingInteraksi)} 枚
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Cozy Home Living Room Stage + Built-in Speech Bubble & 3-Bite Prop System */}
                  <div className="my-4 flex flex-col items-center justify-center relative">
                    <Pet3DPedestalShowcase
                      pet={petSpecies}
                      skorEvolusi={activeStudentAccount.skorEvolusi}
                      isHatched={activeStudentAccount.isHatched === true}
                      hatchClicks={activeStudentAccount.hatchClicks || 0}
                      onEggTap={handleEggTapPersist}
                      onHatchComplete={handleHatchComplete}
                      activeInteractionType={activeInteractionType}
                      interactionTriggerKey={interactionTriggerKey}
                      onSpeechUpdate={(msg) => setSpeechBubble(msg)}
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
                      {stageInfo.nextStageAt && (
                        <p className="text-xs text-slate-400 mt-1.5">
                          距离下一阶段进化还需{' '}
                          <span className="text-emerald-400 font-black">
                            {Math.max(0, stageInfo.nextStageAt - activeStudentAccount.skorEvolusi)} 分
                          </span>{' '}
                          （互动只消耗爱心币，绝不扣减成长分！）
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Adoption Picker Header + 5 Pet Interactions */}
                  <div>
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-xs font-bold text-slate-400">
                        {activeStudentAccount.isHatched !== true
                          ? '👆 请先连续点击上方 3D 神秘宠物蛋 3 次完成破壳孵化，或点击右侧更换萌宠：'
                          : '👆 点击 3D 萌宠或下方按钮互动（仅消耗爱心币，不扣成长分）：'}
                      </span>
                      <button
                        onClick={() => setShowPetPicker(!showPetPicker)}
                        className="text-xs font-bold text-amber-400 hover:underline"
                      >
                        {showPetPicker ? '收起63种萌宠图鉴' : '🔄 更换63种萌宠伙伴'}
                      </button>
                    </div>

                    {showPetPicker ? (
                      <div className="max-h-64 overflow-y-auto grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5 p-3 rounded-2xl bg-slate-950 border border-slate-800">
                        {petsCatalog.map((pet) => (
                          <button
                            key={pet.id}
                            onClick={() => handleSelectNewPetSpecies(pet.id)}
                            className={`p-2.5 rounded-xl border text-center transition-all flex flex-col items-center ${
                              pet.id === activeStudentAccount.petSpeciesId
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
                        <p className="text-xs text-rose-200/80 mt-1">
                          加油表现获得老师表扬加分，或保持连续 3 周零违规（系统自动恢复 +3 分），恢复至 ≥ 80 分即可唤醒萌宠互动！
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-5 gap-2.5">
                        {PET_INTERACTIONS_5.map((inter) => {
                          const isHatchedNow = activeStudentAccount.isHatched === true;
                          const canAfford =
                            isHatchedNow &&
                            activeStudentAccount.syilingInteraksi >= inter.coinCost;
                          return (
                            <button
                              key={inter.id}
                              onClick={() => handleStudentPetInteraction(inter.id)}
                              disabled={!canAfford || submittingAction}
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

      {/* Teacher PIN Unlock Modal (Default 12345678) */}
      {showPinModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleVerifyPin}
            className="bg-slate-900 border-2 border-amber-500/50 rounded-3xl max-w-md w-full p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-amber-400" />
                <h3 className="text-lg font-black text-white">
                  教师安全解锁 · Pengesahan Guru
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPinModal(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 mb-4">
              请输入学校教师统一安全密码以解锁{' '}
              <span className="text-amber-300 font-bold">
                {showPinModal === 'CELEBRATE'
                  ? '🎉 全班集体庆祝 (+0.5 爱心币)'
                  : '🔒 班级电视快速正向加分'}
              </span>
              （提交后或 60 秒无操作自动重新上锁）：
            </p>

            <input
              type="password"
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError('');
              }}
              placeholder="输入教师密码 (12345678)"
              autoFocus
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-center text-lg font-black tracking-widest text-white focus:outline-none focus:border-amber-400"
            />
            {pinError && <p className="text-xs text-rose-400 font-bold mt-2">{pinError}</p>}

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowPinModal(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs"
              >
                确认解锁
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Teacher Quick Positive Merit Modal on Classroom TV (Positive merits only; no demerits on public TV) */}
      {showTeacherMeritModal && isTeacherUnlocked && (
        <div
          onClick={touchTeacherActivity}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="bg-slate-900 border-2 border-emerald-500/50 rounded-3xl max-w-3xl w-full p-6 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div>
                <span className="text-xs font-bold text-emerald-400">
                  🔓 教师已解锁 ({unlockSecondsLeft}s 后自动上锁)
                </span>
                <h3 className="text-xl font-black text-white">
                  🌟 课堂即时正向表扬加分 ({selectedClass})
                </h3>
              </div>
              <button
                onClick={() => {
                  setShowTeacherMeritModal(false);
                  setIsTeacherUnlocked(false);
                }}
                className="p-2 rounded-xl bg-slate-800 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="my-4 overflow-y-auto flex-1 space-y-4 pr-1">
              {/* Step 1: Select students */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-black text-slate-300 uppercase">
                    1. 选择受表扬学生 (已选 {selectedStudentIdsForMerit.length} 人)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedStudentIdsForMerit(accounts.map((a) => a.studentId))
                      }
                      className="text-xs font-bold text-amber-400 hover:underline"
                    >
                      全选全班
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIdsForMerit([])}
                      className="text-xs font-bold text-slate-400 hover:underline"
                    >
                      清空
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-48 overflow-y-auto p-2 rounded-2xl bg-slate-950 border border-slate-800">
                  {accounts.map((acc) => {
                    const checked = selectedStudentIdsForMerit.includes(acc.studentId);
                    return (
                      <button
                        key={acc.studentId}
                        type="button"
                        onClick={() => {
                          setSelectedStudentIdsForMerit((prev) =>
                            prev.includes(acc.studentId)
                              ? prev.filter((id) => id !== acc.studentId)
                              : [...prev, acc.studentId]
                          );
                        }}
                        className={`p-2.5 rounded-xl border text-left text-xs font-bold flex items-center justify-between transition-all ${
                          checked
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}
                      >
                        <span className="truncate">
                          {acc.studentNameZh
                            ? `${acc.studentNameZh} ${acc.studentName}`
                            : acc.studentName}
                        </span>
                        {checked && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Select Merit Rule */}
              <div>
                <label className="text-xs font-black text-slate-300 uppercase block mb-2">
                  2. 选择《SPI Bil. 7/2003》正向加分条目（每 +1 成长分自动派发 +0.5 枚爱心币）
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-2 rounded-2xl bg-slate-950 border border-slate-800">
                  {meritRules.map((rule) => {
                    const active = selectedMeritRuleCode === rule.code;
                    return (
                      <button
                        key={rule.code}
                        type="button"
                        onClick={() => setSelectedMeritRuleCode(rule.code)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-amber-400">{rule.code}</span>
                          <span className="text-xs font-black text-emerald-400">
                            +{rule.points} 分 / +{formatSyiling(rule.points * 0.5)} 🪙
                          </span>
                        </div>
                        <div className="text-xs font-bold mt-1">{rule.descZh}</div>
                        <div className="text-[11px] text-slate-400">{rule.descBm}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                🔒 提交后将立即在大屏播放表扬特效，并自动重新上锁
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowTeacherMeritModal(false);
                    setIsTeacherUnlocked(false);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                >
                  取消并上锁
                </button>
                <button
                  type="button"
                  onClick={handleTeacherMeritSubmit}
                  disabled={submittingAction || selectedStudentIdsForMerit.length === 0}
                  className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-xs flex items-center gap-1.5"
                >
                  <Star className="w-4 h-4" />
                  <span>确认加分并立即上锁</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default PortalKelasTVView;
