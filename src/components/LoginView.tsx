import React, { useState, useEffect } from 'react';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword,
  signInAnonymously,
  GoogleAuthProvider,
  signInWithPopup,
  updateProfile,
  sendPasswordResetEmail,
  setPersistence,
  inMemoryPersistence,
  signOut
} from 'firebase/auth';
import { collection, doc, getDoc, getDocs, setDoc, serverTimestamp } from 'firebase/firestore';
import {
  auth,
  db,
  isFirestoreWriteQuotaExhausted,
  markFirestoreWriteQuotaExhausted,
} from '../firebase';
import { SchoolSettings } from '../types';
import { 
  School, 
  Lock, 
  Mail, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  AlertCircle, 
  CheckCircle2, 
  Sparkles,
  Info,
  Key,
  Smartphone,
  GraduationCap,
  CreditCard,
  Users,
  Tv
} from 'lucide-react';
import { InstallAppModal } from './InstallAppModal';
import { SchoolLogo } from './SchoolLogo';
import { DEFAULT_SCHOOL_CODE, resolveRecordSchoolCode } from '../utils/schoolTenant';
import { deepSanitizeFirestore } from '../utils/sanitizeFirestore';
import { OFFICIAL_TEACHERS } from '../constants/officialRoster';

export const ACCESS_DENIED_NOT_SCHOOL_MEMBER =
  'Akses Ditolak: Bukan Warga SJK(C) Chung Hua Balingian';

export const VISITOR_PASS_EXPIRED_MESSAGE =
  'Tempoh Akses 1 Jam Telah Tamat. Sila hubungi Guru Besar.';

interface LoginViewProps {
  schoolSettings: SchoolSettings | null;
  onLoginSuccess: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  schoolSettings,
  onLoginSuccess,
}) => {
  const [loginRoleTab, setLoginRoleTab] = useState<'STAFF' | 'MURID' | 'TV_KELAS' | 'INSPECTOR'>('STAFF');
  const [isSetupMode, setIsSetupMode] = useState(false);
  const [isRegisterAccountMode, setIsRegisterAccountMode] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visitorCodeInput, setVisitorCodeInput] = useState('');
  const [visitorPasswordInput, setVisitorPasswordInput] = useState('');
  const [studentIcInput, setStudentIcInput] = useState('');
  const [studentPassword, setStudentPassword] = useState('12345678');
  const [tvClassSelection, setTvClassSelection] = useState<string>('Tahun 1');
  const [tvPassword, setTvPassword] = useState<string>('12345678');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const denied = sessionStorage.getItem('isepadu_auth_denied_msg');
      if (denied) {
        sessionStorage.removeItem('isepadu_auth_denied_msg');
        return denied;
      }
    }
    return null;
  });
  const [resetStatus, setResetStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [sendingReset, setSendingReset] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);

  // Pick up any forced-logout access denied message from App.tsx verification
  useEffect(() => {
    const checkDeniedMsg = () => {
      if (typeof window === 'undefined') return;
      const denied = sessionStorage.getItem('isepadu_auth_denied_msg');
      if (denied) {
        sessionStorage.removeItem('isepadu_auth_denied_msg');
        setErrorMsg(denied);
        setLoading(false);
      }
    };
    checkDeniedMsg();
    const timer = setInterval(checkDeniedMsg, 400);
    return () => clearInterval(timer);
  }, []);

  // Switch off legacy one-time setup form if school settings exist
  useEffect(() => {
    if (schoolSettings && isSetupMode) {
      setIsSetupMode(false);
    }
  }, [schoolSettings, isSetupMode]);

  // Initial Principal Setup state (strictly blank by default, never prefilled)
  const [setupToken, setSetupToken] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [principalName, setPrincipalName] = useState('');
  const [principalEmail, setPrincipalEmail] = useState('');
  const [principalPassword, setPrincipalPassword] = useState('');

  // Handle Student IC Login (Real Email/Password Auth ONLY, never anonymous + Verified against student_master/students)
  const handleStudentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetStatus(null);

    const cleanedIc = studentIcInput.replace(/[\s-]/g, '').trim().toUpperCase();
    if (!cleanedIc || cleanedIc.length < 6) {
      setErrorMsg('Sila masukkan No. MyKid / Kad Pengenalan murid yang sah.');
      return;
    }

    if (studentPassword.trim() !== '12345678') {
      setErrorMsg('Kata laluan murid tidak sah. Sila gunakan kata laluan rasmi sekolah: 12345678');
      return;
    }

    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('isepadu_tv_kelas_active');
      sessionStorage.removeItem('isepadu_tv_kelas_class');
    }

    const mappedStudentEmail = `${cleanedIc.toLowerCase()}@murid.sjkcchb.edu.my`;

    const verifyAndProvisionStudentProfile = async (uid: string) => {
      const userDocRef = doc(db, 'users', uid);
      const existingSnap = await getDoc(userDocRef).catch(() => null);
      if (existingSnap && existingSnap.exists()) {
        const existingData = existingSnap.data();
        const roleUpper = String(existingData?.role || '').toUpperCase();
        if (
          (roleUpper === 'MURID' || roleUpper === 'STUDENT') &&
          (existingData?.schoolCode === 'YCC3404' || !existingData?.schoolCode)
        ) {
          if (
            (existingData?.schoolCode !== 'YCC3404' || existingData?.role !== 'MURID') &&
            !isFirestoreWriteQuotaExhausted()
          ) {
            await setDoc(
              userDocRef,
              { schoolCode: 'YCC3404', role: 'MURID', active: true, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch((err) => {
              markFirestoreWriteQuotaExhausted(err);
            });
          }
          return true;
        }
      }

      // Query student_master (and fallback to students) for matching noKp / icNumber
      const isInactiveStatus = (statusVal: any) => {
        const s = String(statusVal || '').trim().toUpperCase();
        return ['BERPINDAH', 'TIDAK AKTIF', 'INACTIVE', 'KELUAR', 'TRANSFERRED'].includes(s);
      };

      let matchedDocId = '';
      let matchedStudentData: any = null;

      try {
        const masterSnap = await getDocs(collection(db, 'student_master'));
        for (const d of masterSnap.docs) {
          const data: any = d.data();
          const docIc = String(data.noKp || data.icNumber || data.ic || data.mykid || '')
            .replace(/[\s-]/g, '')
            .trim()
            .toUpperCase();
          if (docIc && docIc === cleanedIc && !isInactiveStatus(data.studyStatus || data.status)) {
            matchedDocId = String(data.student_id || data.studentId || d.id).trim();
            matchedStudentData = data;
            break;
          }
        }
      } catch (err) {
        console.warn('student_master lookup error:', err);
      }

      // Fallback check in active year `students` collection if not yet in `student_master`
      if (!matchedStudentData) {
        try {
          const studentsSnap = await getDocs(collection(db, 'students'));
          for (const d of studentsSnap.docs) {
            const data: any = d.data();
            const docIc = String(data.noKp || data.icNumber || data.ic || data.mykid || '')
              .replace(/[\s-]/g, '')
              .trim()
              .toUpperCase();
            if (docIc && docIc === cleanedIc && !isInactiveStatus(data.studyStatus || data.status)) {
              matchedDocId = String(data.student_id || data.studentId || d.id).trim();
              matchedStudentData = data;
              break;
            }
          }
        } catch (err) {
          console.warn('students fallback lookup error:', err);
        }
      }

      if (!matchedStudentData) {
        return false;
      }

      const resolvedSchoolCode =
        resolveRecordSchoolCode(matchedStudentData) ||
        schoolSettings?.schoolCode ||
        DEFAULT_SCHOOL_CODE ||
        'YCC3404';
      if (resolvedSchoolCode !== 'YCC3404') {
        return false;
      }

      const studentClassName =
        matchedStudentData.currentClass ||
        matchedStudentData.className ||
        matchedStudentData.class ||
        '';

      const studentProfilePayload = deepSanitizeFirestore({
        uid,
        email: mappedStudentEmail,
        role: 'MURID',
        studentId: matchedDocId,
        student_id: matchedStudentData.student_id || matchedDocId,
        noKp: cleanedIc,
        icNumber: cleanedIc,
        ic: cleanedIc,
        name: matchedStudentData.name || 'Murid',
        className: studentClassName,
        class_assigned: studentClassName,
        schoolCode: 'YCC3404',
        active: true,
        isPreRegistered: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!isFirestoreWriteQuotaExhausted()) {
        await setDoc(userDocRef, studentProfilePayload, { merge: true }).catch((err) => {
          markFirestoreWriteQuotaExhausted(err);
        });
      }
      return true;
    };

    try {
      setLoading(true);
      if (auth.currentUser?.isAnonymous) {
        await signOut(auth).catch(() => {});
      }
      try {
        const signInCred = await signInWithEmailAndPassword(auth, mappedStudentEmail, '12345678');
        const verified = await verifyAndProvisionStudentProfile(signInCred.user.uid);
        if (!verified) {
          await signOut(auth).catch(() => {});
          setErrorMsg(ACCESS_DENIED_NOT_SCHOOL_MEMBER);
          return;
        }
        onLoginSuccess();
        return;
      } catch (signInErr: any) {
        const isStorageQuotaError =
          signInErr?.code === 'auth/internal-error' ||
          String(signInErr?.message || '').toLowerCase().includes('transaction was aborted') ||
          String(signInErr?.message || '').toLowerCase().includes('file_error_no_space') ||
          String(signInErr?.message || '').toLowerCase().includes('indexeddb');

        if (isStorageQuotaError) {
          await setPersistence(auth, inMemoryPersistence);
        }

        if (
          signInErr?.code === 'auth/user-not-found' ||
          signInErr?.code === 'auth/invalid-credential' ||
          isStorageQuotaError
        ) {
          // First-time student login: create real Email/Password Auth session, check student_master, rollback & signOut if not found
          const createCred = await createUserWithEmailAndPassword(auth, mappedStudentEmail, '12345678');
          const matchedAndSaved = await verifyAndProvisionStudentProfile(createCred.user.uid);
          if (!matchedAndSaved) {
            await createCred.user.delete().catch(() => {});
            await signOut(auth).catch(() => {});
            setErrorMsg(ACCESS_DENIED_NOT_SCHOOL_MEMBER);
            return;
          }
          onLoginSuccess();
          return;
        }
        throw signInErr;
      }
    } catch (err: any) {
      console.error('Student sign in error:', err);
      if (err?.code === 'auth/wrong-password') {
        setErrorMsg('Kata laluan murid tidak sah. Sila gunakan kata laluan rasmi sekolah: 12345678');
      } else {
        setErrorMsg(ACCESS_DENIED_NOT_SCHOOL_MEMBER);
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle Classroom TV Account Login (📺 Portal Kelas / TV Kelas — ONLY channel permitted to use signInAnonymously after password 12345678)
  const handlePortalKelasTVLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetStatus(null);

    if (tvPassword.trim() !== '12345678') {
      setErrorMsg('Kata laluan Portal Kelas (TV Kelas) tidak sah. Sila gunakan kata laluan rasmi sekolah: 12345678');
      return;
    }

    if (typeof window !== 'undefined') {
      sessionStorage.setItem('isepadu_tv_kelas_active', '1');
      sessionStorage.setItem('isepadu_tv_kelas_class', tvClassSelection);
    }

    try {
      setLoading(true);
      // If a non-anonymous user was signed in previously, sign out first so Portal Kelas runs strictly in the restricted anonymous channel
      if (auth.currentUser && !auth.currentUser.isAnonymous) {
        await signOut(auth).catch(() => {});
      }
      if (!auth.currentUser) {
        await signInAnonymously(auth);
      }
      onLoginSuccess();
    } catch (err: any) {
      console.error('TV Kelas anonymous sign in error:', err);
      setErrorMsg('Gagal membuka Portal Kelas (TV Kelas). Sila pastikan Anonymous Auth diaktifkan.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Official Visitor Login (🏛️ Pegawai Pelawat: PPD / JPN / Nazir — 1-Hour Auto-Expiring Read-Only Pass)
  const handleVisitorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetStatus(null);

    const rawCode = visitorCodeInput.trim();
    const rawPw = visitorPasswordInput.trim();
    if (!rawCode) {
      setErrorMsg('Sila masukkan ID Pelawat (Contoh: PPD-8421).');
      return;
    }
    if (!rawPw || rawPw.length < 6) {
      setErrorMsg('Sila masukkan Kata Laluan Sementara 6 aksara (Contoh: KPM739).');
      return;
    }

    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('isepadu_tv_kelas_active');
      sessionStorage.removeItem('isepadu_tv_kelas_class');
    }

    const mappedEmail = rawCode.includes('@')
      ? rawCode.toLowerCase()
      : `${rawCode.toLowerCase()}@visitor.sjkcchb.edu.my`;

    const parseTsMs = (ts: any): number => {
      if (!ts) return 0;
      if (typeof ts?.toMillis === 'function') return ts.toMillis();
      if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
      if (typeof ts === 'number') return ts;
      const p = Date.parse(String(ts));
      return Number.isNaN(p) ? 0 : p;
    };

    try {
      setLoading(true);
      if (auth.currentUser?.isAnonymous) {
        await signOut(auth).catch(() => {});
      }

      let cred;
      try {
        cred = await signInWithEmailAndPassword(auth, mappedEmail, rawPw);
      } catch (signInErr: any) {
        const isStorageQuotaError =
          signInErr?.code === 'auth/internal-error' ||
          String(signInErr?.message || '').toLowerCase().includes('transaction was aborted') ||
          String(signInErr?.message || '').toLowerCase().includes('file_error_no_space') ||
          String(signInErr?.message || '').toLowerCase().includes('indexeddb');
        if (isStorageQuotaError) {
          await setPersistence(auth, inMemoryPersistence);
          cred = await signInWithEmailAndPassword(auth, mappedEmail, rawPw);
        } else {
          throw signInErr;
        }
      }

      const uid = cred.user.uid;
      const [userSnap, passSnap] = await Promise.all([
        getDoc(doc(db, 'users', uid)).catch(() => null),
        getDoc(doc(db, 'visitor_passes', uid)).catch(() => null),
      ]);

      const userData: any = userSnap?.exists() ? userSnap.data() : null;
      const passData: any = passSnap?.exists() ? passSnap.data() : null;
      const record = passData || userData;

      if (!record || String(record.role || '').toUpperCase() !== 'INSPECTOR') {
        await signOut(auth).catch(() => {});
        setErrorMsg(ACCESS_DENIED_NOT_SCHOOL_MEMBER);
        return;
      }

      const isActive =
        record.active === true &&
        (userData ? userData.active !== false : true) &&
        (passData ? passData.active !== false : true);
      const expiresAtMs =
        parseTsMs(passData?.expiresAt) || parseTsMs(userData?.expiresAt);
      const isExpired = !expiresAtMs || Date.now() >= expiresAtMs;

      if (!isActive || isExpired) {
        await signOut(auth).catch(() => {});
        setErrorMsg(VISITOR_PASS_EXPIRED_MESSAGE);
        return;
      }

      onLoginSuccess();
    } catch (err: any) {
      console.error('Visitor sign in error:', err);
      if (
        err?.code === 'auth/user-not-found' ||
        err?.code === 'auth/invalid-credential' ||
        err?.code === 'auth/wrong-password'
      ) {
        setErrorMsg(
          'ID Pelawat atau Kata Laluan Sementara tidak sah. Sila semak semula kad pas pelawat daripada Guru Besar.'
        );
      } else {
        setErrorMsg(VISITOR_PASS_EXPIRED_MESSAGE);
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle Google Real-Name Login for Teachers & Principals (verified against users/YCC3404 in App.tsx)
  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setResetStatus(null);
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('isepadu_tv_kelas_active');
      sessionStorage.removeItem('isepadu_tv_kelas_class');
    }
    try {
      setLoading(true);
      if (auth.currentUser?.isAnonymous) {
        await signOut(auth).catch(() => {});
      }
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      onLoginSuccess();
    } catch (err: any) {
      console.error('Google sign in error:', err);
      if (err?.code !== 'auth/popup-closed-by-user') {
        setErrorMsg(`Log masuk Google gagal: ${err?.message || 'Sila gunakan emel & kata laluan.'}`);
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle Self-Service Password Reset
  const handleResetPassword = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Sila masukkan alamat e-mel DELIMa anda di ruangan e-mel terlebih dahulu.');
      return;
    }
    setSendingReset(true);
    setResetStatus(null);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetStatus({
        type: 'success',
        message: `Pautan tetapan semula kata laluan telah berjaya dihantar ke e-mel: ${cleanEmail}. Sila semak peti masuk atau folder Spam/Junk anda.`,
      });
      setErrorMsg(null);
    } catch (err: any) {
      console.error('Reset password error:', err);
      let errMsg = 'Gagal menghantar pautan tetapan semula.';
      if (err.code === 'auth/user-not-found') {
        errMsg = 'Akaun e-mel ini belum didaftarkan di dalam sistem. Sila hubungi Guru Besar.';
      } else if (err.code === 'auth/invalid-email') {
        errMsg = 'Format alamat e-mel tidak sah.';
      }
      setResetStatus({
        type: 'error',
        message: `${errMsg} (${err.code || err.message})`,
      });
    } finally {
      setSendingReset(false);
    }
  };

  // Handle Real-Name Email/Password Login for Teachers & Principals (verified against users/${uid} with schoolCode: 'YCC3404' in App.tsx)
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetStatus(null);

    const rawInput = email.trim();
    if (!rawInput) {
      setErrorMsg('请输入您的 DELIMa 或工作邮箱 (Sila masukkan emel anda)');
      return;
    }

    // Allow official teachers (e.g. HO HUI HUA / g-36297763@moe-dl.edu.my / 710811135336 / HHH) to enter email, name, short code, or IC
    const normalizedInputLower = rawInput.toLowerCase();
    const normalizedInputUpper = rawInput.toUpperCase().replace(/\s+/g, ' ');
    const normalizedIcCandidate = rawInput.replace(/[\s-]/g, '');
    const matchedOfficialTeacher = OFFICIAL_TEACHERS.find(
      (t) =>
        t.email.toLowerCase() === normalizedInputLower ||
        t.name.toUpperCase() === normalizedInputUpper ||
        t.code.toUpperCase() === normalizedInputUpper ||
        (t.ic && t.ic === normalizedIcCandidate)
    );

    const cleanEmail = matchedOfficialTeacher
      ? matchedOfficialTeacher.email.toLowerCase().trim()
      : normalizedInputLower;

    if (!password || password.length < 6) {
      setErrorMsg('密码最少需 6 位字符 (Kata laluan sekurang-kurangnya 6 aksara)');
      return;
    }

    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('isepadu_tv_kelas_active');
      sessionStorage.removeItem('isepadu_tv_kelas_class');
    }

    try {
      setLoading(true);
      if (auth.currentUser?.isAnonymous) {
        await signOut(auth).catch(() => {});
      }
      if (isRegisterAccountMode) {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (fullName.trim() || matchedOfficialTeacher?.name) {
          await updateProfile(cred.user, {
            displayName: fullName.trim() || matchedOfficialTeacher?.name || '',
          }).catch(() => {});
        }
        onLoginSuccess();
        return;
      }
      try {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
        onLoginSuccess();
        return;
      } catch (signInErr: any) {
        const cleanPw = password.trim();
        const isOfficialPasswordMatch =
          cleanPw === '12345678' ||
          (matchedOfficialTeacher &&
            (cleanPw === matchedOfficialTeacher.ic ||
              cleanPw.toUpperCase() === (matchedOfficialTeacher.staffFileNo || '').toUpperCase() ||
              cleanPw.toUpperCase() ===
                (matchedOfficialTeacher.staffFileNo || '').replace(/\./g, '').toUpperCase() ||
              cleanPw === 'sjkcchb2026'));

        if (
          (signInErr?.code === 'auth/user-not-found' ||
            signInErr?.code === 'auth/invalid-credential' ||
            signInErr?.code === 'auth/wrong-password') &&
          isOfficialPasswordMatch
        ) {
          // 1. If the Firebase Auth user already exists under one of the official default passwords (12345678 or IC), try signing in with those
          const fallbackPasswords = Array.from(
            new Set(
              [
                cleanPw,
                '12345678',
                matchedOfficialTeacher?.ic || '',
                matchedOfficialTeacher?.staffFileNo || '',
                'sjkcchb2026',
              ].filter((p) => p && p.length >= 6)
            )
          );

          for (const candidatePw of fallbackPasswords) {
            if (candidatePw === password) continue;
            try {
              await signInWithEmailAndPassword(auth, cleanEmail, candidatePw);
              onLoginSuccess();
              return;
            } catch {
              // continue to next candidate or creation
            }
          }

          // 2. If user does not exist in Firebase Auth yet, auto-create the Firebase Auth account for this official YCC3404 teacher
          try {
            const cred = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPw);
            if (matchedOfficialTeacher?.name) {
              await updateProfile(cred.user, { displayName: matchedOfficialTeacher.name }).catch(
                () => {}
              );
            }
            onLoginSuccess();
            return;
          } catch (createErr: any) {
            if (createErr?.code !== 'auth/email-already-in-use') {
              throw createErr;
            }
          }
        }
        throw signInErr;
      }
    } catch (err: any) {
      console.error('Sign in error:', err);

      // Auto-recover from IndexedDB FILE_ERROR_NO_SPACE / transaction aborted errors
      const isStorageQuotaError =
        err?.code === 'auth/internal-error' ||
        String(err?.message || '').toLowerCase().includes('transaction was aborted') ||
        String(err?.message || '').toLowerCase().includes('file_error_no_space') ||
        String(err?.message || '').toLowerCase().includes('indexeddb');

      if (isStorageQuotaError) {
        try {
          console.warn('Recovering from storage error using inMemoryPersistence...');
          await setPersistence(auth, inMemoryPersistence);
          if (isRegisterAccountMode) {
            const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
            if (fullName.trim()) {
              await updateProfile(cred.user, { displayName: fullName.trim() }).catch(() => {});
            }
          } else {
            await signInWithEmailAndPassword(auth, cleanEmail, password);
          }
          onLoginSuccess();
          return;
        } catch (retryErr: any) {
          console.error('Retry sign in error:', retryErr);
          err = retryErr;
        }
      }

      let msg = isRegisterAccountMode ? 'Pendaftaran akaun gagal.' : '登录失败，请检查账号与密码。';
      if (err.code === 'auth/email-already-in-use') {
        msg = isRegisterAccountMode
          ? 'E-mel ini telah didaftarkan. Sila gunakan tab "Log Masuk" untuk memasuki sistem.'
          : 'Kata laluan tidak sepadan dengan kata laluan yang telah ditukar sebelum ini. Sila klik "Lupa Kata Laluan?" untuk menetapkan semula melalui e-mel DELIMa.';
      } else if (err.code === 'auth/operation-not-allowed') {
        msg = '⚠️ Firebase 控制台尚未启用【电子邮件/密码】登录方式！';
      } else if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        msg = matchedOfficialTeacher
          ? `Kata laluan bagi ${matchedOfficialTeacher.name} (${cleanEmail}) tidak sepadan. Sila cuba kata laluan piawai (12345678) atau No. KP (${matchedOfficialTeacher.ic}), atau klik "Lupa Kata Laluan?" untuk tetapan semula.`
          : `${ACCESS_DENIED_NOT_SCHOOL_MEMBER} (E-mel atau kata laluan tidak sah)`;
      } else if (err.code === 'auth/wrong-password') {
        msg = '密码错误，请输入本系统独立密码（Kata laluan asal piawai: 12345678）。';
      } else if (err.code === 'auth/too-many-requests') {
        msg = '登录尝试次数过多，请稍候再试。';
      } else if (err.code === 'auth/network-request-failed') {
        msg = '网络连接失败，请检查网络连接。';
      } else if (err.code === 'auth/internal-error') {
        msg = 'Pelayar anda mengalami masalah storan sementara (IndexedDB). Sila segarkan semula halaman (Refresh).';
      }
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  // Handle Initial Principal & School Setup (Atomic backend execution, safe once-only)
  const handlePrincipalSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!setupToken.trim()) {
      setErrorMsg('请输入一次性服务器设立密钥 (SETUP_TOKEN)');
      return;
    }
    if (!schoolName.trim()) {
      setErrorMsg('请填写学校全称 (Sila masukkan nama sekolah)');
      return;
    }
    if (!principalEmail.trim() || !principalEmail.includes('@')) {
      setErrorMsg('请填写有效的校长邮箱 (Sila masukkan emel Pengetua)');
      return;
    }
    if (principalPassword.length < 6) {
      setErrorMsg('密码最少需 6 位 (Kata laluan sekurang-kurangnya 6 aksara)');
      return;
    }

    try {
      setLoading(true);
      const cleanEmail = principalEmail.trim().toLowerCase();

      // Secure backend call: Atomic single-time setup with SETUP_TOKEN
      const res = await fetch('/api/setup/init-school', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setupToken: setupToken.trim(),
          schoolName: schoolName.trim(),
          schoolCode: schoolCode.trim().toUpperCase(),
          principalName: principalName.trim() || '校长',
          principalEmail: cleanEmail,
          principalPassword,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '设立学校时发生错误');
      }

      // Automatically sign in with the new Principal credentials
      try {
        await signInWithEmailAndPassword(auth, cleanEmail, principalPassword);
        onLoginSuccess();
      } catch (loginErr: any) {
        if (
          loginErr?.code === 'auth/internal-error' ||
          String(loginErr?.message || '').toLowerCase().includes('transaction was aborted') ||
          String(loginErr?.message || '').toLowerCase().includes('file_error_no_space') ||
          String(loginErr?.message || '').toLowerCase().includes('indexeddb')
        ) {
          try {
            await setPersistence(auth, inMemoryPersistence);
            await signInWithEmailAndPassword(auth, cleanEmail, principalPassword);
            onLoginSuccess();
            return;
          } catch (retryLoginErr) {
            console.error('Retry setup login error:', retryLoginErr);
          }
        }
        if (loginErr.code === 'auth/operation-not-allowed' || loginErr.message?.includes('PASSWORD_LOGIN_DISABLED') || loginErr.code === 'auth/configuration-not-found') {
          setErrorMsg('学校档案已成功保存入库！检测到 Firebase 控制台尚未开启【电子邮件/密码】登录提供商。请在 Firebase 控制台 Authentication > Sign-in method 启用 Email/Password 即可登录。');
          setIsSetupMode(false);
          setEmail(cleanEmail);
          return;
        }
        throw loginErr;
      }
    } catch (err: any) {
      console.error('Setup error:', err);
      setErrorMsg(`初始化设立失败: ${err.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950">
      <div className="max-w-md w-full">
        
        {/* Top Branding Card */}
        <div className="text-center mb-6">
          <SchoolLogo
            className="w-16 h-16 mx-auto mb-3"
            src={schoolSettings?.schoolLogo || schoolSettings?.logoUrl}
            schoolCode={schoolSettings?.schoolCode}
          />
          <h2 className="text-2xl font-bold text-white tracking-tight">
            {schoolSettings?.schoolName || 'iSEPADU AI Portal Sekolah'}
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            {schoolSettings?.slogan || 'Sistem Pengurusan Sekolah Bersepadu'} <span className="text-slate-600">|</span> Berbilang Sekolah
          </p>
        </div>

        {/* Main Form Container */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl backdrop-blur-md">
          
          {/* Top-Level Portal Switcher: Staf/Guru vs Murid vs 📺 TV Kelas vs 🏛️ Pegawai Pelawat */}
          <div className="grid grid-cols-2 sm:grid-cols-4 bg-slate-950 p-1.5 rounded-2xl mb-5 border border-slate-800 text-[11px] font-bold gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLoginRoleTab('STAFF');
                setErrorMsg(null);
                setResetStatus(null);
              }}
              className={`py-2.5 px-2 rounded-xl transition flex items-center justify-center space-x-1.5 ${
                loginRoleTab === 'STAFF'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>Staf / Guru</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginRoleTab('MURID');
                setIsSetupMode(false);
                setIsRegisterAccountMode(false);
                setErrorMsg(null);
                setResetStatus(null);
              }}
              className={`py-2.5 px-2 rounded-xl transition flex items-center justify-center space-x-1.5 ${
                loginRoleTab === 'MURID'
                  ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-900/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span>Portal Murid</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginRoleTab('TV_KELAS');
                setIsSetupMode(false);
                setIsRegisterAccountMode(false);
                setErrorMsg(null);
                setResetStatus(null);
              }}
              className={`py-2.5 px-2 rounded-xl transition flex items-center justify-center space-x-1.5 ${
                loginRoleTab === 'TV_KELAS'
                  ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-900/40 font-black'
                  : 'text-amber-300/80 hover:text-amber-300'
              }`}
            >
              <Tv className="w-3.5 h-3.5 shrink-0" />
              <span>📺 TV Kelas</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginRoleTab('INSPECTOR');
                setIsSetupMode(false);
                setIsRegisterAccountMode(false);
                setErrorMsg(null);
                setResetStatus(null);
              }}
              className={`py-2.5 px-2 rounded-xl transition flex items-center justify-center space-x-1 ${
                loginRoleTab === 'INSPECTOR'
                  ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 shadow-lg shadow-amber-900/40 font-black'
                  : 'text-yellow-300/85 hover:text-yellow-200'
              }`}
              title="🏛️ Pegawai Pelawat (PPD / JPN / Nazir)"
            >
              <span>🏛️ Pegawai Pelawat</span>
            </button>
          </div>

          {/* Secondary Staff Sub-tabs (only shown in STAFF mode) */}
          {loginRoleTab === 'STAFF' && (
            <div className="flex bg-slate-950/70 p-1 rounded-xl mb-5 border border-slate-800/80 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setIsSetupMode(false);
                  setIsRegisterAccountMode(false);
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 rounded-lg transition ${
                  !isSetupMode && !isRegisterAccountMode ? 'bg-slate-800 text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                Log Masuk Staf
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSetupMode(false);
                  setIsRegisterAccountMode(true);
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 rounded-lg transition flex items-center justify-center space-x-1 ${
                  !isSetupMode && isRegisterAccountMode ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Daftar Sekolah / Akaun</span>
              </button>
            </div>
          )}

          {schoolSettings && !isRegisterAccountMode && (
            <div className="mb-5 p-2.5 bg-emerald-950/30 border border-emerald-800/30 rounded-xl text-center text-[11px] text-emerald-300 flex items-center justify-center space-x-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Portal Aktif: <strong className="text-white font-semibold">{schoolSettings.schoolName}</strong> ({schoolSettings.schoolCode})</span>
            </div>
          )}

          {/* Error Message Alert */}
          {errorMsg && (
            <div className="mb-5 p-3.5 bg-rose-950/60 border border-rose-800/50 rounded-xl text-rose-200 text-xs sm:text-sm flex items-start space-x-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="whitespace-pre-line leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {loginRoleTab === 'INSPECTOR' ? (
            /* --- 🏛️ Pegawai Pelawat (PPD / JPN / Nazir) 1-Hour Read-Only Visitor Pass Login Form --- */
            <form onSubmit={handleVisitorLogin} className="space-y-4">
              <div className="p-3 bg-amber-950/40 border border-amber-500/40 rounded-xl text-xs text-amber-200 flex items-start space-x-2.5">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-black text-amber-300">
                    🏛️ Pegawai Pelawat (PPD / JPN / Nazir)
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Masukkan ID Pelawat &amp; Kata Laluan Sementara yang dijana oleh Guru Besar. Akses beroperasi dalam <strong>Mod Baca Sahaja (Read-Only)</strong> dan tamat secara automatik.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>ID Pelawat (Kod Pas Sementara)</span>
                  <span className="text-[11px] text-amber-400 font-bold">Contoh: PPD-8421</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Key className="w-4 h-4 text-amber-400" />
                  </div>
                  <input
                    type="text"
                    value={visitorCodeInput}
                    onChange={(e) => setVisitorCodeInput(e.target.value.toUpperCase())}
                    placeholder="Contoh: PPD-8421"
                    required
                    className="w-full pl-10 pr-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>Kata Laluan Sementara</span>
                  <span className="text-[11px] text-slate-400 font-normal">6 Aksara (Contoh: KPM739)</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={visitorPasswordInput}
                    onChange={(e) => setVisitorPasswordInput(e.target.value)}
                    placeholder="Contoh: KPM739"
                    required
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-black text-sm rounded-xl shadow-lg shadow-amber-900/30 transition disabled:opacity-50 flex items-center justify-center space-x-2"
              >
                <Eye className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Mengesahkan Pas Pelawat...'
                    : 'Log Masuk Pegawai Pelawat (Baca Sahaja)'}
                </span>
              </button>
            </form>
          ) : loginRoleTab === 'TV_KELAS' ? (
            /* --- 📺 Portal Kelas (TV Kelas) Full-Screen Pet Garden Login Form --- */
            <form onSubmit={handlePortalKelasTVLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>Pilih Kelas (Paparan TV Kelas)</span>
                  <span className="text-[11px] text-amber-400 font-bold">Taman Haiwan Sahsiah</span>
                </label>
                <select
                  value={tvClassSelection}
                  onChange={(e) => setTvClassSelection(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  {['Prasekolah', 'Tahun 1', 'Tahun 2', 'Tahun 3', 'Tahun 4', 'Tahun 5', 'Tahun 6'].map((cls) => (
                    <option key={cls} value={cls}>
                      🏫 {cls} — Taman Haiwan Kelas
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>Kata Laluan TV Kelas</span>
                  <span className="text-[11px] text-slate-500 font-normal">Kata laluan piawai: 12345678</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={tvPassword}
                    onChange={(e) => setTvPassword(e.target.value)}
                    placeholder="12345678"
                    required
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="p-3 bg-slate-950/80 rounded-xl border border-amber-500/30 text-[11px] text-slate-300 space-y-1">
                <div className="flex items-center text-amber-300 font-bold space-x-1.5">
                  <Tv className="w-3.5 h-3.5 shrink-0" />
                  <span>📺 Mod Paparan TV Kelas (Privasi Penuh)</span>
                </div>
                <p>
                  Paparan skrin penuh Taman Haiwan Kelas. Semua bar navigasi pentadbiran, markah peperiksaan dan rekod kesalahan disembunyikan sepenuhnya.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-sm rounded-xl shadow-lg shadow-amber-900/30 transition disabled:opacity-50 flex items-center justify-center space-x-2"
              >
                <Tv className="w-4 h-4" />
                <span>{loading ? 'Membuka TV Kelas...' : `Buka Portal TV Kelas (${tvClassSelection})`}</span>
              </button>
            </form>
          ) : loginRoleTab === 'MURID' ? (
            /* --- Student Portal Login Form (IC + Fixed Default Password 12345678, No Password Change/Forgot Links) --- */
            <form onSubmit={handleStudentLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>No. MyKid / Kad Pengenalan Murid</span>
                  <span className="text-[11px] text-emerald-400 font-normal">Tanpa sengkang (-)</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    value={studentIcInput}
                    onChange={(e) => setStudentIcInput(e.target.value.replace(/[\s-]/g, ''))}
                    placeholder="Contoh: 150812130456"
                    required
                    className="w-full pl-10 pr-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>Kata Laluan</span>
                  <span className="text-[11px] text-slate-500 font-normal">Kata laluan seragam sekolah</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={studentPassword}
                    onChange={(e) => setStudentPassword(e.target.value)}
                    placeholder="12345678"
                    required
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-800 text-[11px] text-slate-400 space-y-1">
                <div className="flex items-center text-emerald-300 font-medium space-x-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Panduan Log Masuk Portal Murid</span>
                </div>
                <p>
                  Sila masukkan <strong className="text-white">No. MyKid / Kad Pengenalan</strong> murid dan kata laluan rasmi sekolah <strong className="text-emerald-300 font-mono">12345678</strong>.
                </p>
                <p className="text-slate-500">
                  Akaun murid diuruskan sepenuhnya oleh pihak pentadbiran sekolah.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-sm rounded-xl shadow-lg shadow-emerald-900/30 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    <span>Menyemak Rekod Murid...</span>
                  </>
                ) : (
                  <>
                    <GraduationCap className="w-4 h-4" />
                    <span>Log Masuk Portal Murid</span>
                  </>
                )}
              </button>
            </form>
          ) : !isSetupMode ? (
            /* --- Standard Login / Sign-Up Form --- */
            <form onSubmit={handleLogin} className="space-y-4">
              {isRegisterAccountMode && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Nama Penuh Anda (Pentadbir / Guru)
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="cth: Cikgu Ahmad / Guru Besar"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  DELIMa 邮箱 / 登录账号 (Emel)
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contoh: g-12345678@moe-dl.edu.my"
                    required
                    className="w-full pl-10 pr-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>系统登录密码 (Kata Laluan)</span>
                  <span className="text-[11px] text-slate-500 font-normal">最少6位字符</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Kata Laluan Piawai: 12345678"
                    required
                    minLength={6}
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Helper buttons: Auto-fill default password & Forgot password */}
                <div className="mt-2 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setPassword('12345678');
                      setErrorMsg(null);
                    }}
                    className="inline-flex items-center space-x-1 text-emerald-400 hover:text-emerald-300 font-medium py-1 px-2 rounded-lg bg-emerald-950/40 border border-emerald-800/40 hover:bg-emerald-900/40 transition"
                  >
                    <Key className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Isi Kata Laluan Asal: <strong>12345678</strong></span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetPassword}
                    disabled={sendingReset}
                    className="text-blue-400 hover:text-blue-300 underline underline-offset-2 transition disabled:opacity-50"
                  >
                    {sendingReset ? 'Menghantar...' : 'Lupa kata laluan?'}
                  </button>
                </div>
              </div>

              {/* Password Reset Feedback Alert */}
              {resetStatus && (
                <div className={`p-3 rounded-xl border text-xs flex items-start space-x-2 ${
                  resetStatus.type === 'success' 
                    ? 'bg-emerald-950/60 border-emerald-800/60 text-emerald-200' 
                    : 'bg-rose-950/60 border-rose-800/60 text-rose-200'
                }`}>
                  {resetStatus.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-relaxed">{resetStatus.message}</span>
                </div>
              )}

              {/* DELIMa Policy Reminder */}
              <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-800 text-[11px] text-slate-400 space-y-1">
                <div className="flex items-center text-amber-300/90 font-medium space-x-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Peringatan Kata Laluan Piawai</span>
                </div>
                <p>
                  Kata laluan asal piawai bagi semua akaun guru dan staf ialah: <strong className="text-amber-200">12345678</strong>.
                </p>
                <p className="text-slate-500">
                  Selepas log masuk, anda boleh menukar kata laluan peribadi bila-bila masa melalui menu 🔑 Tukar Kata Laluan.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-medium text-sm rounded-xl shadow-lg shadow-blue-900/30 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    <span>{isRegisterAccountMode ? 'Mendaftar Akaun...' : '正在验证中...'}</span>
                  </>
                ) : (
                  <>
                    <span>{isRegisterAccountMode ? 'Daftar Akaun & Teruskan Persediaan Sekolah' : '登录出勤系统 / Log Masuk'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full py-2.5 px-4 bg-slate-950 hover:bg-slate-800/90 border border-slate-700 text-slate-200 font-semibold text-xs rounded-xl transition disabled:opacity-50 flex items-center justify-center space-x-2"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Log Masuk dengan Google (DELIMa / Gmail Rasmi)</span>
              </button>
            </form>
          ) : (
            /* --- Initial Principal Setup Form --- */
            <form onSubmit={handlePrincipalSetup} className="space-y-4">
              <div className="p-3 bg-indigo-950/40 border border-indigo-800/40 rounded-xl text-xs text-indigo-300 mb-2">
                <div className="font-semibold mb-1 flex items-center space-x-1">
                  <ShieldCheck className="w-4 h-4 text-indigo-400" />
                  <span>校长首次启用与学校配置</span>
                </div>
                <p className="text-slate-300">
                  首次使用请设定学校名称与校长管理密码。保存后系统将永久锁定，用于全校出勤记录及报表抬头发放。
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <Key className="w-3.5 h-3.5" />
                    <span>一次性初始化设立密钥 (SETUP_TOKEN) *</span>
                  </span>
                  <span className="text-[11px] text-slate-500 font-normal">环境变量配置</span>
                </label>
                <input
                  type="password"
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  placeholder="请输入服务器配置的一次性安全密钥"
                  required
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  仅持有服务器一次性设立密钥的校长方可执行此唯一一次初始化。
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  学校全称 (Nama Rasmi Sekolah) *
                </label>
                <input
                  type="text"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  placeholder="例如：国民型华文小学 / Sekolah Jenis Kebangsaan"
                  required
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    学校编号 (Kod Sekolah)
                  </label>
                  <input
                    type="text"
                    value={schoolCode}
                    onChange={(e) => setSchoolCode(e.target.value)}
                    placeholder="例: JBC1001"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 uppercase font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    校长姓名 (Nama Guru Besar)
                  </label>
                  <input
                    type="text"
                    value={principalName}
                    onChange={(e) => setPrincipalName(e.target.value)}
                    placeholder="例: 陈校长 / Guru Besar"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  校长登录邮箱 (Emel Pengetua) *
                </label>
                <input
                  type="email"
                  value={principalEmail}
                  onChange={(e) => setPrincipalEmail(e.target.value)}
                  placeholder="例如：pengetua@school.edu.my"
                  required
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  校长管理员密码 (Kata Laluan Pentadbir) *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={principalPassword}
                    onChange={(e) => setPrincipalPassword(e.target.value)}
                    placeholder="最少6位字符"
                    required
                    minLength={6}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-medium text-sm rounded-xl shadow-lg shadow-indigo-900/30 transition disabled:opacity-50 flex items-center justify-center space-x-2"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    <span>正在创建学校与校长账号...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>确认设立并进入系统 / Simpan & Mulakan</span>
                  </>
                )}
              </button>
            </form>
          )}

          {/* Footer note */}
          {!isSetupMode && !schoolSettings && (
            <div className="mt-5 text-center">
              <button
                onClick={() => setIsSetupMode(true)}
                className="text-xs text-indigo-400 hover:text-indigo-300 underline underline-offset-4"
              >
                首次使用？点击进行校长初始设立 (Persediaan Pengetua)
              </button>
            </div>
          )}

          {/* Mobile App Install Guidance Button */}
          <div className="mt-5 pt-4 border-t border-slate-800 text-center">
            <button
              type="button"
              onClick={() => setShowInstallModal(true)}
              className="inline-flex items-center space-x-2 text-xs text-blue-400 hover:text-blue-300 font-medium transition py-1.5 px-3 rounded-xl hover:bg-slate-800/80"
            >
              <Smartphone className="w-4 h-4 text-blue-400" />
              <span>📱 如何安装至 Android 或 iPhone 手机桌面 (App)？</span>
            </button>
          </div>

        </div>

        {/* Security and Cloud Verification Footer */}
        <div className="mt-6 text-center text-xs text-slate-500 flex items-center justify-center space-x-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>Firebase Cloud Authentication & Security Rules ABAC Enforced</span>
        </div>

        {/* Mobile App Install Guidance Modal */}
        <InstallAppModal
          isOpen={showInstallModal}
          onClose={() => setShowInstallModal(false)}
        />
      </div>
    </div>
  );
};
