/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  auth,
  db,
  isFirestoreWriteQuotaExhausted,
  markFirestoreWriteQuotaExhausted,
} from './firebase';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { doc, getDoc, onSnapshot, collection, query, where, getDocs, setDoc, serverTimestamp } from 'firebase/firestore';
import { deepSanitizeFirestore } from './utils/sanitizeFirestore';
import { UserProfile, SchoolSettings, SchoolProfile, UserRole, StaffCategory } from './types';
import { Header } from './components/Header';
import { LoginView } from './components/LoginView';
import { SchoolOnboardingView } from './components/SchoolOnboardingView';
import { ISEPADUShell } from './components/Shell/ISEPADUShell';
import { PortalMuridView } from './components/Student/PortalMuridView';
import { PortalKelasTVView } from './components/HEM/PortalKelasTVView';
import { SchoolTenantProvider } from './contexts/SchoolTenantContext';
import {
  DEFAULT_SCHOOL_CODE,
  DEFAULT_SCHOOL_NAME,
  DEFAULT_SCHOOL_SLOGAN,
  isLegacyDefaultSchool,
  normalizeActiveSchoolCode,
  resolveRecordSchoolCode,
  scopedDocId,
  setRuntimeActiveSchoolCode,
} from './utils/schoolTenant';
import { OFFICIAL_TEACHERS } from './constants/officialRoster';
import { School, Loader2, UserX, LogOut } from 'lucide-react';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile | null>(null);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [accessDeniedReason, setAccessDeniedReason] = useState<'DEACTIVATED' | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState<boolean>(false);
  const [activeView, setActiveView] = useState<'staff' | 'principal'>('staff');

  const activeSchoolCode = currentUserProfile
    ? resolveRecordSchoolCode(currentUserProfile)
    : '';

  // Keep runtime schoolCode synced for deep helper functions
  useEffect(() => {
    setRuntimeActiveSchoolCode(activeSchoolCode || DEFAULT_SCHOOL_CODE);
  }, [activeSchoolCode]);

  // 1. Subscribe to the logged-in user's school profile (schools/{schoolCode}) & scoped school_settings
  useEffect(() => {
    // Before login, fetch neutral/legacy header info optionally so login screen isn't empty
    if (!currentUserProfile) {
      fetch('/api/school-info')
        .then((res) => res.json())
        .then((info) => {
          if (info?.initialized) {
            setSchoolSettings((prev) => prev || ({
              schoolName: info.schoolName,
              schoolCode: info.schoolCode,
              schoolLogo: info.schoolLogo || info.logoUrl || '',
              slogan: info.slogan || DEFAULT_SCHOOL_SLOGAN,
              principalEmail: info.principalEmail || '',
              principalUid: '',
            } as SchoolSettings));
          }
        })
        .catch(() => {});
      return;
    }

    const code = normalizeActiveSchoolCode(activeSchoolCode);
    const settingsDocId = scopedDocId(code, 'general');

    // Hydrate via server API immediately
    fetch(`/api/school-info?schoolCode=${encodeURIComponent(code)}`)
      .then((res) => res.json())
      .then((info) => {
        if (info?.schoolName) {
          setSchoolSettings((prev) => ({
            ...(prev || { principalEmail: '', principalUid: '' }),
            schoolCode: code,
            schoolName: info.schoolName,
            schoolLogo: info.schoolLogo || info.logoUrl || prev?.schoolLogo || '',
            logoUrl: info.logoUrl || info.schoolLogo || prev?.logoUrl || '',
            slogan: info.slogan || prev?.slogan || DEFAULT_SCHOOL_SLOGAN,
            adminEmails: info.adminEmails || prev?.adminEmails || [],
            principalEmail: info.principalEmail || prev?.principalEmail || '',
            principalUid: prev?.principalUid || '',
          }));
        }
      })
      .catch((err) => console.warn('Scoped school info fetch:', err));

    const unsubSchool = onSnapshot(
      doc(db, 'schools', code),
      (snap) => {
        if (snap.exists()) {
          const sp = snap.data() as SchoolProfile;
          setSchoolProfile(sp);
          setSchoolSettings((prev) => ({
            ...(prev || { principalEmail: '', principalUid: '' }),
            schoolCode: sp.schoolCode || code,
            schoolName: sp.schoolName || prev?.schoolName || (isLegacyDefaultSchool(code) ? DEFAULT_SCHOOL_NAME : code),
            schoolLogo: sp.logoUrl || prev?.schoolLogo || '',
            logoUrl: sp.logoUrl || '',
            slogan: sp.slogan || prev?.slogan || DEFAULT_SCHOOL_SLOGAN,
            adminEmails: sp.adminEmails || prev?.adminEmails || [],
            principalEmail: sp.principalEmail || prev?.principalEmail || '',
            principalUid: sp.principalUid || prev?.principalUid || '',
          }));
        }
      },
      (err) => console.warn('schools/{code} subscription:', err)
    );

    const unsubSettings = onSnapshot(
      doc(db, 'school_settings', settingsDocId),
      (docSnap) => {
        if (docSnap.exists()) {
          const s = docSnap.data() as SchoolSettings;
          setSchoolSettings((prev) => ({
            ...s,
            schoolCode: s.schoolCode || prev?.schoolCode || code,
            schoolName: prev?.schoolName && schoolProfile?.schoolName ? schoolProfile.schoolName : s.schoolName,
            schoolLogo: schoolProfile?.logoUrl || s.schoolLogo || s.logoUrl || prev?.schoolLogo || '',
            slogan: schoolProfile?.slogan || s.slogan || prev?.slogan || DEFAULT_SCHOOL_SLOGAN,
            adminEmails: schoolProfile?.adminEmails || s.adminEmails || prev?.adminEmails || [],
          }));
        } else if (isLegacyDefaultSchool(code)) {
          setSchoolSettings((prev) => prev || ({
            schoolCode: DEFAULT_SCHOOL_CODE,
            schoolName: DEFAULT_SCHOOL_NAME,
            slogan: DEFAULT_SCHOOL_SLOGAN,
            principalEmail: '',
            principalUid: '',
          }));
        }
      },
      (error) => console.warn('School settings subscription:', error)
    );

    return () => {
      unsubSchool();
      unsubSettings();
    };
  }, [currentUserProfile?.uid, activeSchoolCode]);

  // 2. Listen to Auth State
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAccessDeniedReason(null);
      setNeedsOnboarding(false);

      if (!user) {
        setCurrentUserProfile(null);
        setSchoolProfile(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const isTvSessionFlag =
          typeof window !== 'undefined' &&
          sessionStorage.getItem('isepadu_tv_kelas_active') === '1';

        // Strict Restricted Anonymous Channel: ONLY allowed when entering Portal Kelas (TV Kelas) with password 12345678
        if (user.isAnonymous) {
          if (!isTvSessionFlag) {
            await signOut(auth).catch(() => {});
            setCurrentUserProfile(null);
            setLoading(false);
            return;
          }
          const tvClass =
            (typeof window !== 'undefined' &&
              sessionStorage.getItem('isepadu_tv_kelas_class')) ||
            'Tahun 1';
          // In Portal Kelas anonymous mode, NEVER read/write users, personnel, student_master, uasa_results, or mysg_catalog
          setCurrentUserProfile({
            uid: user.uid,
            name: `TV Kelas — ${tvClass}`,
            email: '',
            role: 'portal_kelas' as any,
            className: tvClass,
            class_assigned: tvClass,
            schoolCode: 'YCC3404',
            active: true,
          } as any);
          setLoading(false);
          return;
        }

        const userEmail = (user.email || '').toLowerCase().trim();
        const isStudentAuthEmail = userEmail.endsWith('@murid.sjkcchb.edu.my');
        const isVisitorAuthEmail = userEmail.endsWith('@visitor.sjkcchb.edu.my');
        const isDesignatedAdmin =
          userEmail === 'sjkcchb2026@gmail.com' ||
          userEmail === 'sean3919531@gmail.com' ||
          userEmail === 'g-55297726@moe-dl.edu.my';
        const adminDocRef = doc(db, 'admins', user.uid);
        const adminSnap =
          isStudentAuthEmail || isVisitorAuthEmail
            ? null
            : await getDoc(adminDocRef).catch(() => null);
        const isLegacySuperAdmin =
          !isStudentAuthEmail &&
          !isVisitorAuthEmail &&
          ((adminSnap && adminSnap.exists()) || isDesignatedAdmin);

        if (isDesignatedAdmin && (!adminSnap || !adminSnap.exists()) && !isFirestoreWriteQuotaExhausted()) {
          await setDoc(
            adminDocRef,
            {
              uid: user.uid,
              email: userEmail,
              role: 'SYSTEM_ADMIN',
              schoolCode: 'YCC3404',
              name: user.displayName || 'Pentadbir Sistem',
              createdAt: serverTimestamp(),
            },
            { merge: true }
          ).catch((err) => {
            markFirestoreWriteQuotaExhausted(err);
          });
        }

        // Fetch existing user profile from /users/{uid}
        const userDocRef = doc(db, 'users', user.uid);
        let resolvedUserSnap = await getDoc(userDocRef);

        // Special handling for Student IC accounts (@murid.sjkcchb.edu.my) if /users/{uid} hasn't finished writing yet
        if (!resolvedUserSnap.exists() && isStudentAuthEmail) {
          const cleanedIc = userEmail
            .split('@')[0]
            .replace(/[\s-]/g, '')
            .trim()
            .toUpperCase();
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
            console.warn('App student_master lookup:', err);
          }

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
              console.warn('App students fallback lookup:', err);
            }
          }

          if (matchedStudentData) {
            const matchedSchoolCode = resolveRecordSchoolCode(matchedStudentData) || 'YCC3404';
            const studentClassName =
              matchedStudentData.currentClass ||
              matchedStudentData.className ||
              matchedStudentData.class ||
              '';
            const studentProfile = deepSanitizeFirestore({
              uid: user.uid,
              email: userEmail,
              role: 'MURID',
              studentId: matchedDocId,
              student_id: matchedStudentData.student_id || matchedDocId,
              noKp: cleanedIc,
              icNumber: cleanedIc,
              ic: cleanedIc,
              name: matchedStudentData.name || 'Murid',
              className: studentClassName,
              class_assigned: studentClassName,
              schoolCode: matchedSchoolCode,
              active: true,
              isPreRegistered: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (!isFirestoreWriteQuotaExhausted()) {
              await setDoc(userDocRef, studentProfile, { merge: true }).catch((err) => {
                markFirestoreWriteQuotaExhausted(err);
              });
              resolvedUserSnap = await getDoc(userDocRef).catch(() => resolvedUserSnap);
            }
          } else {
            if (typeof window !== 'undefined') {
              sessionStorage.setItem(
                'isepadu_auth_denied_msg',
                'Akses Ditolak: Bukan Warga SJK(C) Chung Hua Balingian'
              );
            }
            await signOut(auth).catch(() => {});
            setCurrentUserProfile(null);
            setLoading(false);
            return;
          }
        }

        // If /users/{uid} doesn't exist yet for staff, try email auto-link for pre-registered users/personnel/teachers/YCC3404 roster
        if (!resolvedUserSnap.exists() && userEmail && !isStudentAuthEmail && !isVisitorAuthEmail) {
          // Stage A: Query pre-registered `users` collection by email
          try {
            const qUsers = query(collection(db, 'users'), where('email', '==', userEmail));
            const querySnap = await getDocs(qUsers);
            if (!querySnap.empty) {
              const matchedDoc =
                querySnap.docs.find((d) => !(d.data() as any)?.mergedIntoUid) || querySnap.docs[0];
              const preData = matchedDoc.data() as UserProfile;
              const matchedSchoolCode = resolveRecordSchoolCode(preData) || 'YCC3404';
              const wasMergedStub = Boolean((preData as any)?.mergedIntoUid);
              const linkedProfile = deepSanitizeFirestore({
                ...preData,
                uid: user.uid,
                schoolCode: matchedSchoolCode,
                isPreRegistered: false,
                active: wasMergedStub ? true : preData.active !== false,
                updatedAt: serverTimestamp(),
              });
              delete (linkedProfile as any).mergedIntoUid;
              if (!isFirestoreWriteQuotaExhausted()) {
                await setDoc(userDocRef, linkedProfile, { merge: true }).catch((err) => {
                  markFirestoreWriteQuotaExhausted(err);
                });
                if (matchedDoc.id !== user.uid && !isFirestoreWriteQuotaExhausted()) {
                  await setDoc(
                    matchedDoc.ref,
                    {
                      mergedIntoUid: user.uid,
                      schoolCode: matchedSchoolCode,
                      isPreRegistered: false,
                    },
                    { merge: true }
                  ).catch((err) => {
                    markFirestoreWriteQuotaExhausted(err);
                  });
                }
                resolvedUserSnap = await getDoc(userDocRef).catch(() => resolvedUserSnap);
              }
            }
          } catch (syncErr) {
            console.warn('Stage A users email lookup:', syncErr);
          }

          // Stage B: Check `personnel` Master Data by email
          if (!resolvedUserSnap.exists()) {
            try {
              const qPersonnel = query(collection(db, 'personnel'), where('email', '==', userEmail));
              const pSnap = await getDocs(qPersonnel);
              if (!pSnap.empty) {
                const pDoc = pSnap.docs[0];
                const pData: any = pDoc.data();
                const matchedSchoolCode = resolveRecordSchoolCode(pData) || 'YCC3404';
                const posUpper = String(pData.position || pData.jawatan || '').toUpperCase();
                const isPrincipalUser =
                  posUpper.includes('GURU BESAR') ||
                  posUpper === 'GB' ||
                  pData.leadershipRole === 'GURU_BESAR';
                const catUpper = String(pData.category || '').toUpperCase();
                const isAkpUser =
                  catUpper === 'AKP' ||
                  posUpper.includes('PKA') ||
                  posUpper.includes('PPM') ||
                  posUpper.includes('PT') ||
                  posUpper.includes('PEMBANTU') ||
                  posUpper.includes('KERANI') ||
                  posUpper.includes('OPERASI');
                const resolvedRole: UserRole = isPrincipalUser
                  ? 'PRINCIPAL'
                  : isAkpUser
                  ? 'AKP'
                  : 'GURU';
                const resolvedCat: StaffCategory = isPrincipalUser
                  ? 'PRINCIPAL'
                  : isAkpUser
                  ? 'AKP'
                  : 'GURU';

                const linkedProfile = deepSanitizeFirestore({
                  uid: user.uid,
                  name:
                    pData.name ||
                    pData.nama ||
                    user.displayName ||
                    userEmail.split('@')[0],
                  email: userEmail,
                  schoolCode: matchedSchoolCode,
                  category: resolvedCat,
                  role: resolvedRole,
                  leadershipRole: isPrincipalUser ? 'GURU_BESAR' : pData.leadershipRole || '',
                  ic: pData.ic || '',
                  phone: pData.phone || pData.noTel || '',
                  grade: pData.grade || pData.gred || '',
                  position: pData.position || pData.jawatan || '',
                  staffFileNo: pData.staffFileNo || pData.noFail || '',
                  personnelId: pDoc.id,
                  active: true,
                  isPreRegistered: false,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                if (!isFirestoreWriteQuotaExhausted()) {
                  await setDoc(userDocRef, linkedProfile, { merge: true }).catch((err) => {
                    markFirestoreWriteQuotaExhausted(err);
                  });
                  resolvedUserSnap = await getDoc(userDocRef).catch(() => resolvedUserSnap);
                }
              }
            } catch (pErr) {
              console.warn('Stage B personnel email lookup:', pErr);
            }
          }

          // Stage C: Offline built-in YCC3404 official staff roster auto-provisioning (Priority over generic `teachers` fallback)
          if (!resolvedUserSnap.exists() && userEmail) {
            const normalizedEmail = userEmail.trim().toLowerCase();
            const matchedRosterStaff = OFFICIAL_TEACHERS.find(
              (t) => (t.email || '').trim().toLowerCase() === normalizedEmail
            );

            if (matchedRosterStaff) {
              try {
                const posUpper = (matchedRosterStaff.position || '').trim().toUpperCase();
                const isPrincipal =
                  matchedRosterStaff.role === 'PRINCIPAL' ||
                  matchedRosterStaff.category === 'PRINCIPAL' ||
                  posUpper === 'GB' ||
                  posUpper === 'GURU BESAR';
                const resolvedLeadershipRole = isPrincipal
                  ? 'GURU_BESAR'
                  : posUpper === 'PK 1' || posUpper === 'PK1'
                  ? 'PK1'
                  : posUpper === 'PK HEM' || posUpper === 'PK_HEM'
                  ? 'PK_HEM'
                  : posUpper === 'PK KK' || posUpper === 'PK_KK'
                  ? 'PK_KK'
                  : undefined;

                const linkedProfile = deepSanitizeFirestore({
                  uid: user.uid,
                  personnelId: matchedRosterStaff.id,
                  name: matchedRosterStaff.name,
                  code: matchedRosterStaff.code,
                  email: normalizedEmail,
                  schoolCode: 'YCC3404',
                  category: isPrincipal ? 'PRINCIPAL' : matchedRosterStaff.category || 'GURU',
                  role: isPrincipal ? 'PRINCIPAL' : matchedRosterStaff.role || 'GURU',
                  leadershipRole: resolvedLeadershipRole,
                  position: matchedRosterStaff.position,
                  ic: matchedRosterStaff.ic,
                  phone: matchedRosterStaff.phone,
                  staffFileNo: matchedRosterStaff.staffFileNo,
                  majorOption: matchedRosterStaff.majorOption,
                  gender: matchedRosterStaff.gender,
                  hasClerkAccess: isPrincipal,
                  isPreRegistered: false,
                  active: true,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });

                if (!isFirestoreWriteQuotaExhausted()) {
                  await setDoc(userDocRef, linkedProfile, { merge: true }).catch((err) => {
                    markFirestoreWriteQuotaExhausted(err);
                  });
                  resolvedUserSnap = await getDoc(userDocRef).catch(() => resolvedUserSnap);
                }
              } catch (rosterErr) {
                console.warn('Stage C OFFICIAL_TEACHERS auto-provision error:', rosterErr);
              }
            }
          }

          // Stage D: Check `teachers` collection by email
          if (!resolvedUserSnap.exists()) {
            try {
              const qTeachers = query(collection(db, 'teachers'), where('email', '==', userEmail));
              const tSnap = await getDocs(qTeachers);
              if (!tSnap.empty) {
                const tDoc = tSnap.docs[0];
                const tData: any = tDoc.data();
                const matchedSchoolCode = resolveRecordSchoolCode(tData) || 'YCC3404';
                const linkedProfile = deepSanitizeFirestore({
                  uid: user.uid,
                  name: tData.name || user.displayName || userEmail.split('@')[0],
                  email: userEmail,
                  schoolCode: matchedSchoolCode,
                  category: 'GURU',
                  role: 'GURU',
                  ic: tData.ic || '',
                  personnelId: tDoc.id,
                  active: true,
                  isPreRegistered: false,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                if (!isFirestoreWriteQuotaExhausted()) {
                  await setDoc(userDocRef, linkedProfile, { merge: true }).catch((err) => {
                    markFirestoreWriteQuotaExhausted(err);
                  });
                  resolvedUserSnap = await getDoc(userDocRef).catch(() => resolvedUserSnap);
                }
              }
            } catch (tErr) {
              console.warn('Stage D teachers email lookup:', tErr);
            }
          }

          // Stage E: Check if email is listed in any registered school's adminEmails
          if (!resolvedUserSnap.exists()) {
            try {
              const qSchools = query(
                collection(db, 'schools'),
                where('adminEmails', 'array-contains', userEmail)
              );
              const sSnap = await getDocs(qSchools);
              if (!sSnap.empty) {
                const sp = sSnap.docs[0].data() as SchoolProfile;
                const matchedSchoolCode = normalizeActiveSchoolCode(
                  sp.schoolCode || sSnap.docs[0].id
                );
                const linkedProfile = deepSanitizeFirestore({
                  uid: user.uid,
                  name: user.displayName || userEmail.split('@')[0] || 'Guru Besar',
                  email: userEmail,
                  schoolCode: matchedSchoolCode,
                  category: 'PRINCIPAL',
                  role: 'PRINCIPAL',
                  leadershipRole: 'GURU_BESAR',
                  hasClerkAccess: true,
                  active: true,
                  isPreRegistered: false,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                if (!isFirestoreWriteQuotaExhausted()) {
                  await setDoc(userDocRef, linkedProfile, { merge: true }).catch((err) => {
                    markFirestoreWriteQuotaExhausted(err);
                  });
                  resolvedUserSnap = await getDoc(userDocRef).catch(() => resolvedUserSnap);
                }
              }
            } catch (sErr) {
              console.warn('Stage E schools adminEmails lookup:', sErr);
            }
          }
        }

        if (resolvedUserSnap.exists()) {
          const profile = resolvedUserSnap.data() as UserProfile;

          // Ensure existing profiles matching OFFICIAL_TEACHERS have accurate role, code, leadershipRole, active=true, and schoolCode
          if (userEmail && !isStudentAuthEmail && !isVisitorAuthEmail) {
            const matchedRosterStaff = OFFICIAL_TEACHERS.find(
              (t) => (t.email || '').trim().toLowerCase() === userEmail
            );
            if (matchedRosterStaff) {
              const posUpper = (matchedRosterStaff.position || '').trim().toUpperCase();
              const isPrincipalRoster =
                matchedRosterStaff.role === 'PRINCIPAL' ||
                matchedRosterStaff.category === 'PRINCIPAL' ||
                posUpper === 'GB' ||
                posUpper === 'GURU BESAR';
              const expectedRole: UserRole = isPrincipalRoster
                ? 'PRINCIPAL'
                : (matchedRosterStaff.role as UserRole) || 'GURU';
              const expectedCategory: StaffCategory = isPrincipalRoster
                ? 'PRINCIPAL'
                : (matchedRosterStaff.category as StaffCategory) || 'GURU';
              const expectedLeadershipRole = isPrincipalRoster
                ? 'GURU_BESAR'
                : posUpper === 'PK 1' || posUpper === 'PK1'
                ? 'PK1'
                : posUpper === 'PK HEM' || posUpper === 'PK_HEM'
                ? 'PK_HEM'
                : posUpper === 'PK KK' || posUpper === 'PK_KK'
                ? 'PK_KK'
                : undefined;

              let needsRosterSync = false;
              const patch: Record<string, any> = {};

              const curRoleUpper = String(profile.role || '').trim().toUpperCase();
              if (
                (isPrincipalRoster && curRoleUpper !== 'PRINCIPAL') ||
                (!isPrincipalRoster &&
                  !['GURU', 'PRINCIPAL', 'GURU_BESAR', 'AKP', 'ADMIN', 'SYSTEM_ADMIN'].includes(
                    curRoleUpper
                  ))
              ) {
                profile.role = expectedRole;
                profile.category = expectedCategory;
                patch.role = expectedRole;
                patch.category = expectedCategory;
                if (isPrincipalRoster) {
                  profile.hasClerkAccess = true;
                  patch.hasClerkAccess = true;
                }
                needsRosterSync = true;
              }
              if (profile.active === false) {
                profile.active = true;
                patch.active = true;
                needsRosterSync = true;
              }
              if (expectedLeadershipRole && profile.leadershipRole !== expectedLeadershipRole) {
                profile.leadershipRole = expectedLeadershipRole as any;
                patch.leadershipRole = expectedLeadershipRole;
                needsRosterSync = true;
              }
              if (matchedRosterStaff.name && !profile.name) {
                profile.name = matchedRosterStaff.name;
                patch.name = matchedRosterStaff.name;
                needsRosterSync = true;
              }
              if (matchedRosterStaff.code && !(profile as any).code) {
                (profile as any).code = matchedRosterStaff.code;
                patch.code = matchedRosterStaff.code;
                needsRosterSync = true;
              }
              if (matchedRosterStaff.position && !profile.position) {
                profile.position = matchedRosterStaff.position;
                patch.position = matchedRosterStaff.position;
                needsRosterSync = true;
              }
              if (profile.schoolCode !== 'YCC3404') {
                profile.schoolCode = 'YCC3404';
                patch.schoolCode = 'YCC3404';
                needsRosterSync = true;
              }
              if (needsRosterSync && !isFirestoreWriteQuotaExhausted()) {
                await setDoc(userDocRef, deepSanitizeFirestore(patch), { merge: true }).catch(
                  (err) => {
                    markFirestoreWriteQuotaExhausted(err);
                  }
                );
              }
            }
          }

          const resolvedCode = resolveRecordSchoolCode(profile) || 'YCC3404';
          const roleUpper = String(profile.role || '').trim().toUpperCase();
          const validRoles = [
            'GURU',
            'GURU_BESAR',
            'PRINCIPAL',
            'MURID',
            'STUDENT',
            'AKP',
            'ADMIN',
            'SYSTEM_ADMIN',
            'INSPECTOR',
          ];

          // Reject any user not belonging to YCC3404 or without a valid school role
          if (resolvedCode !== 'YCC3404' || !validRoles.includes(roleUpper)) {
            if (typeof window !== 'undefined') {
              sessionStorage.setItem(
                'isepadu_auth_denied_msg',
                'Akses Ditolak: Bukan Warga SJK(C) Chung Hua Balingian'
              );
            }
            await signOut(auth).catch(() => {});
            setCurrentUserProfile(null);
            setLoading(false);
            return;
          }

          // Verify 1-hour expiry and active status for INSPECTOR visitor passes
          if (roleUpper === 'INSPECTOR' || isVisitorAuthEmail) {
            const parseTsMs = (ts: any): number => {
              if (!ts) return 0;
              if (typeof ts?.toMillis === 'function') return ts.toMillis();
              if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
              if (typeof ts === 'number') return ts;
              const p = Date.parse(String(ts));
              return Number.isNaN(p) ? 0 : p;
            };
            const passSnap = await getDoc(doc(db, 'visitor_passes', user.uid)).catch(() => null);
            const passData: any = passSnap?.exists() ? passSnap.data() : null;
            const expMs = parseTsMs(passData?.expiresAt) || parseTsMs(profile.expiresAt);
            const isPassActive =
              profile.active !== false && (passData ? passData.active !== false : true);
            if (!isPassActive || !expMs || Date.now() >= expMs) {
              if (typeof window !== 'undefined') {
                sessionStorage.setItem(
                  'isepadu_auth_denied_msg',
                  'Tempoh Akses 1 Jam Telah Tamat. Sila hubungi Guru Besar.'
                );
              }
              await signOut(auth).catch(() => {});
              setCurrentUserProfile(null);
              setLoading(false);
              return;
            }
            profile.role = 'INSPECTOR';
            if (passData?.expiresAt) profile.expiresAt = passData.expiresAt;
            if (passData?.visitorCode) profile.visitorCode = passData.visitorCode;
            if (passData?.agencyNote) profile.agencyNote = passData.agencyNote;
          }

          if (profile.schoolCode !== 'YCC3404') {
            profile.schoolCode = 'YCC3404';
            if (roleUpper !== 'INSPECTOR' && !isFirestoreWriteQuotaExhausted()) {
              await setDoc(userDocRef, { schoolCode: 'YCC3404' }, { merge: true }).catch((err) => {
                markFirestoreWriteQuotaExhausted(err);
              });
            }
          }

          // Preserve legacy superAdmin principal elevation for YCC3404
          if (isLegacySuperAdmin && isLegacyDefaultSchool(resolvedCode) && roleUpper !== 'INSPECTOR') {
            profile.role = 'PRINCIPAL';
            profile.category = 'PRINCIPAL';
            profile.hasClerkAccess = true;
          }

          if (profile.active === false) {
            if (roleUpper === 'INSPECTOR') {
              if (typeof window !== 'undefined') {
                sessionStorage.setItem(
                  'isepadu_auth_denied_msg',
                  'Tempoh Akses 1 Jam Telah Tamat. Sila hubungi Guru Besar.'
                );
              }
              await signOut(auth).catch(() => {});
              setCurrentUserProfile(null);
            } else {
              setAccessDeniedReason('DEACTIVATED');
              setCurrentUserProfile(null);
            }
          } else {
            setCurrentUserProfile(profile);
            const finalRoleUpper = String(profile.role || '').toUpperCase();
            setActiveView(
              finalRoleUpper === 'PRINCIPAL' ||
                finalRoleUpper === 'GURU_BESAR' ||
                profile.category === 'PRINCIPAL' ||
                finalRoleUpper === 'ADMIN' ||
                finalRoleUpper === 'SYSTEM_ADMIN'
                ? 'principal'
                : 'staff'
            );
          }
        } else if (isLegacySuperAdmin) {
          // Legacy YCC3404 designated admin without a /users doc yet
          const fallbackProfile: UserProfile = {
            uid: user.uid,
            name: user.displayName || 'Guru Besar / Pentadbir',
            email: user.email || '',
            schoolCode: 'YCC3404',
            category: 'PRINCIPAL',
            role: 'PRINCIPAL',
            hasClerkAccess: true,
            active: true,
          };
          if (!isFirestoreWriteQuotaExhausted()) {
            await setDoc(userDocRef, deepSanitizeFirestore(fallbackProfile), { merge: true }).catch(
              (err) => {
                markFirestoreWriteQuotaExhausted(err);
              }
            );
          }
          setCurrentUserProfile(fallbackProfile);
          setActiveView('principal');
        } else {
          // Unregistered external account -> Immediately force sign-out and show Akses Ditolak
          if (typeof window !== 'undefined') {
            sessionStorage.setItem(
              'isepadu_auth_denied_msg',
              isVisitorAuthEmail
                ? 'Tempoh Akses 1 Jam Telah Tamat. Sila hubungi Guru Besar.'
                : 'Akses Ditolak: Bukan Warga SJK(C) Chung Hua Balingian'
            );
          }
          await signOut(auth).catch(() => {});
          setCurrentUserProfile(null);
        }
      } catch (err) {
        console.error('Error loading user profile:', err);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // 3. Dual Real-Time Monitoring for INSPECTOR (1-second countdown timer + Firestore onSnapshot on users/{uid} & visitor_passes/{uid})
  useEffect(() => {
    const roleUpper = String(currentUserProfile?.role || '').toUpperCase();
    if (!currentUserProfile?.uid || roleUpper !== 'INSPECTOR') return;

    const parseTsMs = (ts: any): number => {
      if (!ts) return 0;
      if (typeof ts?.toMillis === 'function') return ts.toMillis();
      if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
      if (typeof ts === 'number') return ts;
      const p = Date.parse(String(ts));
      return Number.isNaN(p) ? 0 : p;
    };

    let latestExpiresAtMs = parseTsMs(currentUserProfile.expiresAt);
    let latestActive = currentUserProfile.active !== false;
    let isSigningOut = false;

    const triggerImmediateVisitorSignOut = () => {
      if (isSigningOut) return;
      isSigningOut = true;
      if (typeof window !== 'undefined') {
        sessionStorage.setItem(
          'isepadu_auth_denied_msg',
          'Tempoh Akses 1 Jam Telah Tamat. Sila hubungi Guru Besar.'
        );
      }
      signOut(auth).catch(() => {});
      setCurrentUserProfile(null);
    };

    const checkExpiryNow = () => {
      if (!latestActive || (latestExpiresAtMs > 0 && Date.now() >= latestExpiresAtMs)) {
        triggerImmediateVisitorSignOut();
      }
    };

    checkExpiryNow();

    const unsubUser = onSnapshot(
      doc(db, 'users', currentUserProfile.uid),
      (snap) => {
        if (!snap.exists()) {
          triggerImmediateVisitorSignOut();
          return;
        }
        const data: any = snap.data();
        if (data.active === false) {
          latestActive = false;
          triggerImmediateVisitorSignOut();
          return;
        }
        const exp = parseTsMs(data.expiresAt);
        if (exp > 0) {
          latestExpiresAtMs = exp;
          setCurrentUserProfile((prev) => (prev ? { ...prev, expiresAt: data.expiresAt } : prev));
        }
        checkExpiryNow();
      },
      () => {}
    );

    const unsubPass = onSnapshot(
      doc(db, 'visitor_passes', currentUserProfile.uid),
      (snap) => {
        if (!snap.exists()) return;
        const data: any = snap.data();
        if (data.active === false) {
          latestActive = false;
          triggerImmediateVisitorSignOut();
          return;
        }
        const exp = parseTsMs(data.expiresAt);
        if (exp > 0) {
          latestExpiresAtMs = exp;
          setCurrentUserProfile((prev) => (prev ? { ...prev, expiresAt: data.expiresAt } : prev));
        }
        checkExpiryNow();
      },
      () => {}
    );

    const intervalId = setInterval(checkExpiryNow, 1000);

    return () => {
      unsubUser();
      unsubPass();
      clearInterval(intervalId);
    };
  }, [currentUserProfile?.uid, currentUserProfile?.role]);

  const handleLogout = async () => {
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('isepadu_tv_kelas_active');
      }
      await signOut(auth);
      setAccessDeniedReason(null);
      setNeedsOnboarding(false);
      setCurrentUserProfile(null);
      setSchoolProfile(null);
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-slate-300">
        <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 mb-4 animate-pulse">
          <School className="w-6 h-6" />
        </div>
        <div className="flex items-center space-x-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
          <span>Menyambung ke Portal iSEPADU AI...</span>
        </div>
      </div>
    );
  }

  // Deactivated Screen
  if (firebaseUser && accessDeniedReason === 'DEACTIVATED') {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <Header
          currentUser={null}
          schoolSettings={schoolSettings}
          activeView={activeView}
          setActiveView={setActiveView}
        />
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 text-center shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-rose-950/60 border border-rose-800/60 text-rose-400 flex items-center justify-center mx-auto mb-4">
              <UserX className="w-8 h-8" />
            </div>

            <h3 className="text-xl font-bold text-white mb-2">
              账号已被停用 (Akaun Dinyahaktifkan)
            </h3>

            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed mb-6">
              Akaun anda ({firebaseUser.email}) telah dinyahaktifkan oleh pihak pentadbir sekolah. Sila hubungi Guru Besar atau Pentadbir sekolah anda untuk pengaktifan semula.
            </p>

            <button
              onClick={handleLogout}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-xl transition flex items-center justify-center space-x-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Log Keluar</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  // Multi-School Onboarding (authenticated user without an assigned school profile yet)
  if (firebaseUser && needsOnboarding && !currentUserProfile) {
    return (
      <SchoolOnboardingView
        firebaseUser={firebaseUser}
        onCompleted={(profile, sp) => {
          setNeedsOnboarding(false);
          setCurrentUserProfile(profile);
          if (sp) {
            setSchoolProfile(sp);
            setSchoolSettings({
              schoolCode: sp.schoolCode,
              schoolName: sp.schoolName,
              schoolLogo: sp.logoUrl || '',
              logoUrl: sp.logoUrl || '',
              slogan: sp.slogan || DEFAULT_SCHOOL_SLOGAN,
              adminEmails: sp.adminEmails || [],
              principalEmail: sp.principalEmail || profile.email || '',
              principalUid: sp.principalUid || profile.uid,
            });
          }
        }}
        onLogout={handleLogout}
      />
    );
  }

  // Not logged in -> LoginView
  if (!firebaseUser || !currentUserProfile) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <Header
          currentUser={null}
          schoolSettings={schoolSettings}
          activeView={activeView}
          setActiveView={setActiveView}
        />
        <main className="flex-1">
          <LoginView
            schoolSettings={schoolSettings}
            onLoginSuccess={() => {}}
          />
        </main>
      </div>
    );
  }

  // Classroom TV Portal (📺 Portal Kelas / TV Kelas) when logged in as role === 'portal_kelas'
  if ((currentUserProfile.role as string) === 'portal_kelas') {
    return (
      <SchoolTenantProvider
        schoolCode={activeSchoolCode}
        schoolSettings={schoolSettings}
        schoolProfile={schoolProfile}
      >
        <PortalKelasTVView
          schoolCode={activeSchoolCode || DEFAULT_SCHOOL_CODE}
          initialClassName={
            (currentUserProfile as any).className ||
            (currentUserProfile as any).class_assigned ||
            'Tahun 1'
          }
          onLogout={handleLogout}
        />
      </SchoolTenantProvider>
    );
  }

  // Student Portal (Portal Murid) when logged in as role === 'MURID' / 'murid' / 'student'
  const currentUserRoleUpper = String(currentUserProfile.role || '').toUpperCase();
  if (currentUserRoleUpper === 'MURID' || currentUserRoleUpper === 'STUDENT') {
    return (
      <SchoolTenantProvider
        schoolCode={activeSchoolCode}
        schoolSettings={schoolSettings}
        schoolProfile={schoolProfile}
      >
        <PortalMuridView
          currentUser={currentUserProfile}
          schoolSettings={schoolSettings}
          onLogout={handleLogout}
        />
      </SchoolTenantProvider>
    );
  }

  return (
    <SchoolTenantProvider
      schoolCode={activeSchoolCode}
      schoolSettings={schoolSettings}
      schoolProfile={schoolProfile}
    >
      <ISEPADUShell
        currentUser={currentUserProfile}
        schoolSettings={schoolSettings}
        onUpdateSchoolSettings={(updated) => {
          setSchoolSettings(updated);
          if (updated) {
            setSchoolProfile((prev) => ({
              ...(prev || { schoolCode: normalizeActiveSchoolCode(activeSchoolCode), schoolName: updated.schoolName }),
              schoolCode: normalizeActiveSchoolCode(updated.schoolCode || activeSchoolCode),
              schoolName: updated.schoolName,
              logoUrl: updated.schoolLogo || updated.logoUrl || prev?.logoUrl || '',
              slogan: updated.slogan || prev?.slogan || DEFAULT_SCHOOL_SLOGAN,
              adminEmails: updated.adminEmails || prev?.adminEmails || [],
            }));
          }
        }}
        onLogout={handleLogout}
      />
    </SchoolTenantProvider>
  );
}
