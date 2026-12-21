import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, Plus, Trash2, Search, Filter, Check, 
  FileSpreadsheet, RefreshCw, X, Calendar, Copy,
  Shield, UserCheck, Crown, Printer, ScrollText, CheckCircle2, AlertCircle
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { 
  collection, getDoc, getDocs, doc, 
  setDoc, updateDoc,
  onSnapshot
} from 'firebase/firestore';
import { PersonnelProfile, SchoolSettings, Student, UserProfile } from '../../types';
import { 
  KokoGroup, 
  KokoMembership, 
  TeacherCommitteeRole, 
  StudentCommitteeRole 
} from '../../types/kokurikulum';
import * as XLSX from 'xlsx';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';
import { belongsToSchool, scopedDocId } from '../../utils/schoolTenant';
import {
  buildKokoYearClonePlan,
  filterKokoGroupsForYear,
  getKokoCommitteeDocId,
  resolveKokoCommitteeRecord,
  syncKokoCommitteesToMySGFirestore,
} from '../../utils/kokoMysgSync';
import { MySGJawatankuasaItem } from '../../utils/mysgJawatankuasaCatalog';
import ModuleSuratLantikan, { SuratLantikanMode } from '../AISetiausaha/ModuleSuratLantikan';

interface Props {
  profile: UserProfile;
  role: 'pentadbir' | 'guru' | 'laporan';
  academicYear?: string;
  availableYears?: string[];
  onAcademicYearChange?: (year: string) => void;
  onAddAcademicYear?: (year: string) => Promise<void> | void;
  schoolSettings?: SchoolSettings | null;
  canManageCommittee?: boolean;
  kokoRoleLabel?: string;
}

const DEFAULT_UNIFORMS = ['TKRS', 'Pengakap Kanak-Kanak', 'Bulan Sabit Merah Malaysia (BSMM)'];
const DEFAULT_CLUBS = ['Kelab STEM & Robotik', 'Kelab Bahasa & Budaya', 'Kelab PALS (Pecinta Alam)', 'Kelab SPBT & Perpustakaan', 'Kelab Seni Kreatif'];
const DEFAULT_SPORTS = ['Bola Tampar', 'Bola Keranjang', 'Badminton', 'Olahraga & Merentas Desa', 'Catur & Permainan Tradisional', 'Wushu'];

const CATEGORY_TO_MYSG_INDUK: Record<'uniform' | 'club' | 'sport', string> = {
  uniform: 'JK Unit Badan Beruniform Sekolah',
  club: 'JK Unit Kelab dan Persatuan Sekolah',
  sport: 'JK Unit Sukan dan Permainan (1M1S)',
};

export default function KokoCommitteeManager({
  profile,
  role,
  academicYear: propAcademicYear = '2026',
  availableYears: propAvailableYears,
  onAcademicYearChange,
  onAddAcademicYear,
  schoolSettings,
  canManageCommittee,
  kokoRoleLabel,
}: Props) {
  const { schoolCode: activeSchoolCode, schoolName: tenantSchoolName } = useSchoolTenant();
  const [localYear, setLocalYear] = useState<string>(propAcademicYear || '2026');
  const [localYears, setLocalYears] = useState<string[]>(['2026', '2027', '2028']);
  const [showAddYearInput, setShowAddYearInput] = useState<boolean>(false);
  const [newYearInput, setNewYearInput] = useState<string>('');
  const academicYear = onAcademicYearChange ? propAcademicYear : localYear;
  const yearOptions = useMemo(() => {
    const base = propAvailableYears && propAvailableYears.length > 0 ? propAvailableYears : localYears;
    return Array.from(new Set([...base, academicYear])).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [propAvailableYears, localYears, academicYear]);

  useEffect(() => {
    if (propAcademicYear) setLocalYear(propAcademicYear);
  }, [propAcademicYear]);

  const handleSelectYear = (yr: string) => {
    if (onAcademicYearChange) {
      onAcademicYearChange(yr);
    } else {
      setLocalYear(yr);
    }
  };

  const handleConfirmAddYear = async () => {
    const clean = newYearInput.trim();
    if (!clean) return;
    if (onAddAcademicYear) {
      await onAddAcademicYear(clean);
    } else {
      setLocalYears((prev) => Array.from(new Set([...prev, clean])).sort((a, b) => a.localeCompare(b)));
      setLocalYear(clean);
    }
    setNewYearInput('');
    setShowAddYearInput(false);
  };

  const [activeTab, setActiveTab] = useState<'committee' | 'members' | 'groups'>('committee');
  const [selectedCategory, setSelectedCategory] = useState<'uniform' | 'club' | 'sport'>('uniform');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  
  // Data lists
  const [groups, setGroups] = useState<KokoGroup[]>([]);
  const [memberships, setMemberships] = useState<KokoMembership[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [teachers, setTeachers] = useState<{ id: string; name: string }[]>([]);
  const [personnelProfiles, setPersonnelProfiles] = useState<PersonnelProfile[]>([]);
  const [committees, setCommittees] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);

  // Sync & Surat Lantikan states
  const [syncingMysg, setSyncingMysg] = useState(false);
  const [syncBanner, setSyncBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSuratModal, setShowSuratModal] = useState(false);
  const [suratModalMode, setSuratModalMode] = useState<SuratLantikanMode>('COMMITTEE');
  const [suratTargetTeacherKey, setSuratTargetTeacherKey] = useState<string>('');

  // Cross-year Clone ("Salin dari Sesi 2026") states
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [cloneSourceYear, setCloneSourceYear] = useState<string>('2026');
  const [cloneMode, setCloneMode] = useState<'overwrite' | 'fill-empty'>('overwrite');
  const [cloningYear, setCloningYear] = useState(false);
  const [loadingSourceMysg, setLoadingSourceMysg] = useState(false);
  const [sourceMysgItems, setSourceMysgItems] = useState<MySGJawatankuasaItem[]>([]);

  // Modal / Form states
  const [showAddGroupModal, setShowAddGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [showAssignTeacherModal, setShowAssignTeacherModal] = useState(false);
  const [selectedTeacherRole, setSelectedTeacherRole] = useState<TeacherCommitteeRole>('Ketua Guru Penasihat');
  const [selectedTeacherName, setSelectedTeacherName] = useState('');

  // Student Committee Assignment Modal
  const [showAssignStudentModal, setShowAssignStudentModal] = useState(false);
  const [assignStudentId, setAssignStudentId] = useState('');
  const [assignStudentRole, setAssignStudentRole] = useState<StudentCommitteeRole>('AJK');
  const [assignStudentSubRole, setAssignStudentSubRole] = useState('');

  // Search & Filter for members
  const [memberSearch, setMemberSearch] = useState('');
  const [filterClass, setFilterClass] = useState('semua');

  const canEdit = canManageCommittee !== undefined ? canManageCommittee : role === 'pentadbir';

  // Load Firestore live data
  useEffect(() => {
    setLoading(true);
    const unsubs: (() => void)[] = [];

    // Groups
    unsubs.push(
      onSnapshot(collection(db, 'koko_groups'), (snap) => {
        const list = snap.docs
          .filter(d => belongsToSchool(d.data(), activeSchoolCode))
          .map(d => ({ id: d.id, ...d.data() } as KokoGroup));
        setGroups(list);
      })
    );

    // Memberships
    unsubs.push(
      onSnapshot(collection(db, 'koko_memberships'), (snap) => {
        const list = snap.docs
          .filter(d => belongsToSchool(d.data(), activeSchoolCode))
          .map(d => ({ id: d.id, ...d.data() } as KokoMembership));
        setMemberships(list);
      })
    );

    // Students
    unsubs.push(
      onSnapshot(collection(db, 'students'), (snap) => {
        const list = snap.docs
          .filter(d => belongsToSchool(d.data(), activeSchoolCode))
          .map(d => ({ id: d.id, ...d.data() } as Student));
        setStudents(list);
      })
    );

    // Committees
    unsubs.push(
      onSnapshot(collection(db, 'koko_committees'), (snap) => {
        const map: Record<string, any> = {};
        snap.docs
          .filter(d => belongsToSchool(d.data(), activeSchoolCode))
          .forEach(d => {
            map[d.id] = d.data();
          });
        setCommittees(map);
      })
    );

    // Fetch Teachers from personnel / teachers
    async function fetchPersonnel() {
      try {
        const pSnap = await getDocs(collection(db, 'personnel'));
        const scopedP = pSnap.docs.filter(d => belongsToSchool(d.data(), activeSchoolCode));
        if (scopedP.length > 0) {
          const profiles = scopedP.map(d => ({ ...(d.data() as any), id: d.id } as PersonnelProfile));
          setPersonnelProfiles(profiles);
          const list = profiles.map(p => ({
            id: p.id,
            name: ((p as any).name || (p as any).nama || '').toUpperCase()
          })).filter(t => t.name.length > 0);
          setTeachers(list);
        } else {
          const tSnap = await getDocs(collection(db, 'teachers'));
          const scopedT = tSnap.docs.filter(d => belongsToSchool(d.data(), activeSchoolCode));
          if (scopedT.length > 0) {
            const list = scopedT.map(d => ({
              id: d.id,
              name: (d.data().name || '').toUpperCase()
            })).filter(t => t.name.length > 0);
            setTeachers(list);
          } else {
            const uSnap = await getDocs(collection(db, 'users'));
            const list = uSnap.docs
              .filter(d => belongsToSchool(d.data(), activeSchoolCode))
              .map(d => ({
                id: d.id,
                name: (d.data().name || '').toUpperCase()
              }))
              .filter(t => t.name.length > 0);
            setTeachers(list);
          }
        }
      } catch (err) {
        console.warn('Personnel load error:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchPersonnel();

    return () => {
      unsubs.forEach(u => u());
    };
  }, [activeSchoolCode]);

  // Filter groups by active academicYear first, then by current category
  const yearGroups = useMemo(() => {
    return filterKokoGroupsForYear(groups, academicYear);
  }, [groups, academicYear]);

  const categoryGroups = useMemo(() => {
    return yearGroups.filter(g => g.category === selectedCategory);
  }, [yearGroups, selectedCategory]);

  // Set default group if not set
  useEffect(() => {
    if (categoryGroups.length > 0) {
      const exists = categoryGroups.some(g => g.id === selectedGroupId || g.name === selectedGroupId);
      if (!exists) {
        setSelectedGroupId(categoryGroups[0].id || categoryGroups[0].name);
      }
    } else {
      setSelectedGroupId('');
    }
  }, [categoryGroups, selectedGroupId]);

  const currentGroup = useMemo(() => {
    return yearGroups.find(g => g.id === selectedGroupId || g.name === selectedGroupId) ||
           groups.find(g => g.id === selectedGroupId || g.name === selectedGroupId);
  }, [yearGroups, groups, selectedGroupId]);

  // Current committee record for this group & active academicYear
  const currentCommitteeData = useMemo(() => {
    if (!selectedGroupId) return null;
    return (
      resolveKokoCommitteeRecord(
        committees,
        activeSchoolCode,
        selectedGroupId,
        currentGroup?.name,
        academicYear
      ) || {
        ketuaGuruPenasihat: '',
        guruPenasihat: [],
        pengerusi: null,
        naibPengerusi: null,
        setiausaha: null,
        penolongSetiausaha: null,
        bendahari: null,
        penolongBendahari: null,
        ajkList: [],
      }
    );
  }, [committees, selectedGroupId, currentGroup, activeSchoolCode, academicYear]);

  // Members enrolled in current group
  const groupMembers = useMemo(() => {
    if (!currentGroup) return [];
    return memberships.filter(m => {
      if (currentGroup.category === 'uniform') {
        return m.uniform?.toLowerCase().trim() === currentGroup.name.toLowerCase().trim();
      }
      if (currentGroup.category === 'club') {
        return m.club?.toLowerCase().trim() === currentGroup.name.toLowerCase().trim();
      }
      if (currentGroup.category === 'sport') {
        return m.sport?.toLowerCase().trim() === currentGroup.name.toLowerCase().trim();
      }
      return false;
    });
  }, [memberships, currentGroup]);

  // Filtered members for table
  const filteredGroupMembers = useMemo(() => {
    return groupMembers.filter(m => {
      const matchSearch = (m.name || '').toLowerCase().includes(memberSearch.toLowerCase()) ||
                          (m.student_id || '').toLowerCase().includes(memberSearch.toLowerCase());
      if (!matchSearch) return false;
      if (filterClass !== 'semua' && (m.class || '').toLowerCase() !== filterClass.toLowerCase()) {
        return false;
      }
      return true;
    });
  }, [groupMembers, memberSearch, filterClass]);

  // Unique classes for filter
  const uniqueClasses = useMemo(() => {
    const set = new Set<string>();
    groupMembers.forEach(m => {
      if (m.class) set.add(m.class);
    });
    return Array.from(set).sort();
  }, [groupMembers]);

  const runMySGSync = async (
    nextCommitteesMap: Record<string, any>,
    nextGroupsList?: KokoGroup[]
  ) => {
    setSyncingMysg(true);
    try {
      const groupsForYear = filterKokoGroupsForYear(nextGroupsList || groups, academicYear);
      const res = await syncKokoCommitteesToMySGFirestore({
        schoolCode: activeSchoolCode,
        academicYear,
        groups: groupsForYear,
        committeesByKey: nextCommitteesMap,
        teachers,
        updatedBy: profile?.email || profile?.name || 'kokurikulum',
      });
      setSyncBanner({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
    } finally {
      setSyncingMysg(false);
    }
  };

  // Clone / Copy all units (Unit Beruniform, Kelab & Persatuan, Sukan & Permainan) + Guru Penasihat across academic years
  const availableCloneSources = useMemo(() => {
    return yearOptions.filter((y) => y !== academicYear);
  }, [yearOptions, academicYear]);

  const targetYearAppointedCount = useMemo(() => {
    return yearGroups.reduce((acc, g) => {
      const rec = resolveKokoCommitteeRecord(
        committees,
        activeSchoolCode,
        g.id || g.name,
        g.name,
        academicYear
      );
      const hasTeachers =
        Boolean(String(rec?.ketuaGuruPenasihat || '').trim()) ||
        (Array.isArray(rec?.guruPenasihat) && rec!.guruPenasihat.length > 0);
      return acc + (hasTeachers ? 1 : 0);
    }, 0);
  }, [yearGroups, committees, activeSchoolCode, academicYear]);

  const quick2026ClonePlan = useMemo(() => {
    if (academicYear === '2026') return null;
    return buildKokoYearClonePlan({
      groups,
      committeesByKey: committees,
      schoolCode: activeSchoolCode,
      sourceYear: '2026',
      targetYear: academicYear,
      mode: 'overwrite',
    });
  }, [groups, committees, activeSchoolCode, academicYear]);

  const activeClonePlan = useMemo(() => {
    return buildKokoYearClonePlan({
      groups,
      committeesByKey: committees,
      schoolCode: activeSchoolCode,
      sourceYear: cloneSourceYear,
      targetYear: academicYear,
      sourceMysgItems,
      mode: cloneMode,
    });
  }, [groups, committees, activeSchoolCode, cloneSourceYear, academicYear, sourceMysgItems, cloneMode]);

  const loadSourceMysgForYear = async (srcYear: string) => {
    setLoadingSourceMysg(true);
    try {
      const resolvedSchoolCode = (activeSchoolCode || 'YCC3404').trim() || 'YCC3404';
      const srcSlug = srcYear.trim().replace(/\//g, '-');
      const primaryId = `${resolvedSchoolCode}_${srcSlug}`;
      const configId = `mysg_catalog_${resolvedSchoolCode}_${srcSlug}`;
      const govId = scopedDocId(resolvedSchoolCode, `mysg_jawatankuasa_${srcSlug}`);

      const [primarySnap, configSnap, govSnap] = await Promise.all([
        getDoc(doc(db, 'mysg_catalog', primaryId)).catch(() => null),
        getDoc(doc(db, 'school_config', configId)).catch(() => null),
        getDoc(doc(db, 'school_governance', govId)).catch(() => null),
      ]);

      const items =
        primarySnap?.exists() && Array.isArray(primarySnap.data()?.items) && primarySnap.data().items.length > 0
          ? (primarySnap.data().items as MySGJawatankuasaItem[])
          : configSnap?.exists() && Array.isArray(configSnap.data()?.items) && configSnap.data().items.length > 0
          ? (configSnap.data().items as MySGJawatankuasaItem[])
          : govSnap?.exists() && Array.isArray(govSnap.data()?.items) && govSnap.data().items.length > 0
          ? (govSnap.data().items as MySGJawatankuasaItem[])
          : [];
      setSourceMysgItems(items);
    } catch {
      setSourceMysgItems([]);
    } finally {
      setLoadingSourceMysg(false);
    }
  };

  const handleOpenCloneModal = (preferredSource?: string) => {
    const src =
      preferredSource ||
      (academicYear !== '2026' ? '2026' : availableCloneSources[0] || '2026');
    setCloneSourceYear(src);
    setCloneMode(targetYearAppointedCount > 0 ? 'fill-empty' : 'overwrite');
    setShowCloneModal(true);
    void loadSourceMysgForYear(src);
  };

  const handleExecuteCloneFromSourceYear = async () => {
    if (!canEdit || cloneSourceYear === academicYear) return;
    setCloningYear(true);
    try {
      const nowIso = new Date().toISOString();
      const updatedGroups: KokoGroup[] = [...groups];
      const nextCommitteesMap: Record<string, any> = { ...committees };

      let createdGroupsCount = 0;
      let updatedCommitteesCount = 0;

      for (const unit of activeClonePlan.units) {
        let targetGroupId = unit.targetGroupId;

        if (unit.needsCreateGroup) {
          const newGroupRef = doc(collection(db, 'koko_groups'));
          const newGroupDoc: KokoGroup = {
            id: newGroupRef.id,
            name: unit.unitName,
            category: unit.category,
            schoolCode: activeSchoolCode,
            academicYear,
            createdAt: nowIso,
          };
          await setDoc(newGroupRef, {
            name: newGroupDoc.name,
            category: newGroupDoc.category,
            schoolCode: newGroupDoc.schoolCode,
            academicYear: newGroupDoc.academicYear,
            createdAt: newGroupDoc.createdAt,
          });
          updatedGroups.push(newGroupDoc);
          targetGroupId = newGroupRef.id;
          createdGroupsCount += 1;
        }

        if (
          targetGroupId &&
          (unit.willUpdateCommittee ||
            (unit.needsCreateGroup && (unit.mergedKetua || unit.mergedCoAdvisors.length > 0)))
        ) {
          const docId = getKokoCommitteeDocId(activeSchoolCode, targetGroupId, academicYear);
          const existingTarget =
            resolveKokoCommitteeRecord(
              nextCommitteesMap,
              activeSchoolCode,
              targetGroupId,
              unit.unitName,
              academicYear
            ) || {};

          const payload = {
            pengerusi: null,
            naibPengerusi: null,
            setiausaha: null,
            penolongSetiausaha: null,
            bendahari: null,
            penolongBendahari: null,
            ajkList: [],
            ...existingTarget,
            schoolCode: activeSchoolCode,
            academicYear,
            groupId: targetGroupId,
            groupName: unit.unitName,
            category: unit.category,
            ketuaGuruPenasihat: unit.mergedKetua,
            guruPenasihat: unit.mergedCoAdvisors,
            updatedAt: nowIso,
          };

          await setDoc(doc(db, 'koko_committees', docId), payload, { merge: true });
          nextCommitteesMap[docId] = payload;
          updatedCommitteesCount += 1;
        }
      }

      setShowCloneModal(false);

      const syncRes = await syncKokoCommitteesToMySGFirestore({
        schoolCode: activeSchoolCode,
        academicYear,
        groups: filterKokoGroupsForYear(updatedGroups, academicYear),
        committeesByKey: nextCommitteesMap,
        teachers,
        updatedBy: profile?.email || profile?.name || 'kokurikulum_clone',
      });

      const ubCount = activeClonePlan.countsByCategory.uniform.totalUnits;
      const kpCount = activeClonePlan.countsByCategory.club.totalUnits;
      const spCount = activeClonePlan.countsByCategory.sport.totalUnits;

      setSyncBanner({
        type: syncRes.ok ? 'success' : 'error',
        text: syncRes.ok
          ? `Berjaya menyalin dari Sesi ${cloneSourceYear} ke Sesi ${academicYear}: ${ubCount} Unit Beruniform, ${kpCount} Kelab & Persatuan, ${spCount} Sukan & Permainan (${createdGroupsCount} unit baharu didaftarkan, ${updatedCommitteesCount} jawatankuasa guru penasihat dikemas kini) dan disegerak ke MySG & Surat Lantikan.`
          : `Unit & guru penasihat disalin (${updatedCommitteesCount} unit), namun segerak MySG tergendala: ${syncRes.message}`,
      });
    } catch (err: any) {
      console.error('Error cloning Kokurikulum year:', err);
      setSyncBanner({
        type: 'error',
        text: `Gagal menyalin data Kokurikulum dari Sesi ${cloneSourceYear}: ${err?.message || 'Ralat tidak diketahui'}`,
      });
    } finally {
      setCloningYear(false);
    }
  };

  // Teacher committee actions (year-scoped + auto-sync to Master Data MySG & Surat Lantikan)
  const handleAssignTeacher = async () => {
    if (!currentGroup || !selectedTeacherName) return;
    const rawGroupId = currentGroup.id || currentGroup.name;
    const docId = getKokoCommitteeDocId(activeSchoolCode, rawGroupId, academicYear);
    const data = { ...currentCommitteeData };

    if (selectedTeacherRole === 'Ketua Guru Penasihat') {
      data.ketuaGuruPenasihat = selectedTeacherName;
    } else {
      const currentList: string[] = Array.isArray(data.guruPenasihat) ? data.guruPenasihat : [];
      if (!currentList.includes(selectedTeacherName)) {
        data.guruPenasihat = [...currentList, selectedTeacherName];
      }
    }

    const updatedRecord = {
      ...data,
      schoolCode: activeSchoolCode,
      academicYear,
      groupId: rawGroupId,
      groupName: currentGroup.name,
      category: currentGroup.category,
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'koko_committees', docId), updatedRecord, { merge: true });
      setSuratTargetTeacherKey(selectedTeacherName);
      setShowAssignTeacherModal(false);
      setSelectedTeacherName('');
      await runMySGSync({ ...committees, [docId]: updatedRecord });
    } catch (err) {
      console.error('Error saving teacher committee:', err);
      setSyncBanner({ type: 'error', text: 'Gagal menyimpan lantikan guru penasihat.' });
    }
  };

  const handleRemoveTeacher = async (name: string, roleType: 'ketua' | 'penasihat') => {
    if (!currentGroup) return;
    const rawGroupId = currentGroup.id || currentGroup.name;
    const docId = getKokoCommitteeDocId(activeSchoolCode, rawGroupId, academicYear);
    const data = { ...currentCommitteeData };

    if (roleType === 'ketua') {
      data.ketuaGuruPenasihat = '';
    } else {
      data.guruPenasihat = (data.guruPenasihat || []).filter((n: string) => n !== name);
    }

    const updatedRecord = {
      ...data,
      schoolCode: activeSchoolCode,
      academicYear,
      groupId: rawGroupId,
      groupName: currentGroup.name,
      category: currentGroup.category,
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'koko_committees', docId), updatedRecord, { merge: true });
      await runMySGSync({ ...committees, [docId]: updatedRecord });
    } catch (err) {
      console.error('Error removing teacher:', err);
      setSyncBanner({ type: 'error', text: 'Gagal mengemas kini lantikan guru penasihat.' });
    }
  };

  // Student committee actions
  const handleAssignStudentRole = async () => {
    if (!currentGroup || !assignStudentId) return;
    const rawGroupId = currentGroup.id || currentGroup.name;
    const docId = getKokoCommitteeDocId(activeSchoolCode, rawGroupId, academicYear);
    const member = groupMembers.find(m => m.student_id === assignStudentId);
    if (!member) return;

    const studentObj = {
      studentId: member.student_id,
      name: member.name || '',
      class: member.class || '',
      role: assignStudentRole,
      subRole: assignStudentSubRole
    };

    const data = { ...currentCommitteeData };

    if (assignStudentRole === 'Pengerusi') data.pengerusi = studentObj;
    else if (assignStudentRole === 'Naib Pengerusi') data.naibPengerusi = studentObj;
    else if (assignStudentRole === 'Setiausaha') data.setiausaha = studentObj;
    else if (assignStudentRole === 'Penolong Setiausaha') data.penolongSetiausaha = studentObj;
    else if (assignStudentRole === 'Bendahari') data.bendahari = studentObj;
    else if (assignStudentRole === 'Penolong Bendahari') data.penolongBendahari = studentObj;
    else if (assignStudentRole === 'AJK') {
      const list = Array.isArray(data.ajkList) ? data.ajkList : [];
      // Replace if existing, or add
      const filtered = list.filter((a: any) => a.studentId !== member.student_id);
      data.ajkList = [...filtered, studentObj];
    }

    try {
      await setDoc(doc(db, 'koko_committees', docId), {
        ...data,
        schoolCode: activeSchoolCode,
        academicYear,
        groupId: rawGroupId,
        groupName: currentGroup.name,
        category: currentGroup.category,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      // Update position in membership record if exists
      if (member.id) {
        await updateDoc(doc(db, 'koko_memberships', member.id), {
          position: assignStudentRole
        });
      }

      setShowAssignStudentModal(false);
      setAssignStudentId('');
      setAssignStudentSubRole('');
    } catch (err) {
      console.error('Error assigning student role:', err);
    }
  };

  const handleRemoveStudentRole = async (roleKey: string, studentId?: string) => {
    if (!currentGroup) return;
    const rawGroupId = currentGroup.id || currentGroup.name;
    const docId = getKokoCommitteeDocId(activeSchoolCode, rawGroupId, academicYear);
    const data = { ...currentCommitteeData };

    if (roleKey === 'ajk' && studentId) {
      data.ajkList = (data.ajkList || []).filter((a: any) => a.studentId !== studentId);
    } else {
      data[roleKey] = null;
    }

    try {
      await setDoc(doc(db, 'koko_committees', docId), {
        ...data,
        schoolCode: activeSchoolCode,
        academicYear,
        groupId: rawGroupId,
        groupName: currentGroup.name,
        category: currentGroup.category,
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (err) {
      console.error('Error removing student committee role:', err);
    }
  };

  // Add new group (year-scoped so additions in new sessions do not pollute past years)
  const handleCreateGroup = async () => {
    const cleanName = newGroupName.trim();
    if (!cleanName) return;
    const alreadyExists = yearGroups.some(
      (g) =>
        g.category === selectedCategory &&
        g.name.trim().toUpperCase() === cleanName.toUpperCase()
    );
    if (alreadyExists) {
      setSyncBanner({
        type: 'error',
        text: `Unit "${cleanName}" sudah wujud dalam kategori ini bagi Sesi ${academicYear}.`,
      });
      setShowAddGroupModal(false);
      setNewGroupName('');
      return;
    }
    try {
      await setDoc(doc(collection(db, 'koko_groups')), {
        name: cleanName,
        category: selectedCategory,
        schoolCode: activeSchoolCode,
        academicYear,
        createdAt: new Date().toISOString()
      });
      setNewGroupName('');
      setShowAddGroupModal(false);
    } catch (err) {
      console.error('Error creating group:', err);
    }
  };

  // Export membership to Excel
  const handleExportExcel = () => {
    if (!currentGroup) return;
    const rows = groupMembers.map((m, idx) => ({
      'Bil': idx + 1,
      'No. Pengenalan / ID': m.student_id,
      'Nama Murid': m.name,
      'Kelas': m.class,
      'Jantina': m.gender === 'P' ? 'Perempuan' : 'Lelaki',
      'Unit': currentGroup.name,
      'Kategori': currentGroup.category.toUpperCase(),
      'Jawatan': m.position || 'Ahli Biasa'
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, currentGroup.name.slice(0, 30));
    const aySlug = (academicYear || '2026').replace(/\//g, '-');
    XLSX.writeFile(wb, `Senarai_Ahli_${currentGroup.name.replace(/\s+/g, '_')}_${aySlug}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-600/20 text-blue-400 rounded-2xl border border-blue-500/30">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                  Pengurusan Kokurikulum dan Jawatankuasa
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border ${
                    canEdit
                      ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/70'
                      : 'bg-amber-950/80 text-amber-300 border-amber-700/70'
                  }`}
                >
                  {kokoRoleLabel || (canEdit ? 'Akses Suntingan Penuh (GB / PKKK / SU Koko)' : 'Mod Paparan Sahaja')}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {canEdit
                  ? 'Penetapan Jawatankuasa Guru Penasihat & Barisan Pemimpin Murid (Dibenarkan untuk Guru Besar, PKKK & Setiausaha Kokurikulum)'
                  : 'Mod Paparan Sahaja — Hanya Guru Besar, PK Kokurikulum (PKKK) & Setiausaha Kokurikulum (SU PKKK) dibenarkan mengubah suai struktur unit & jawatankuasa.'}
              </p>
            </div>
          </div>
        </div>

        {/* Year Selector + Category Tabs */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 bg-slate-950 border border-amber-500/40 px-3 py-2 rounded-2xl text-xs font-black text-white whitespace-nowrap shrink-0">
            <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-slate-400 text-[11px]">Tahun:</span>
            <select
              value={academicYear}
              onChange={(e) => {
                if (e.target.value === '__ADD_YEAR__') {
                  setShowAddYearInput(true);
                  return;
                }
                handleSelectYear(e.target.value);
              }}
              aria-label="Pilih Tahun Jawatankuasa Kokurikulum"
              className="bg-slate-900 text-amber-300 border border-slate-700 rounded-lg px-2 py-0.5 text-xs font-black outline-none cursor-pointer"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  Sesi {yr}
                </option>
              ))}
              <option value="__ADD_YEAR__">+ Tambah Tahun...</option>
            </select>
          </div>

          {showAddYearInput && (
            <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded-2xl p-1.5 shrink-0">
              <input
                type="text"
                value={newYearInput}
                onChange={(e) => setNewYearInput(e.target.value)}
                placeholder="cth: 2029"
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white font-bold w-20 outline-none"
              />
              <button
                type="button"
                onClick={handleConfirmAddYear}
                disabled={!newYearInput.trim()}
                className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white cursor-pointer"
                title="Simpan Tahun"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddYearInput(false);
                  setNewYearInput('');
                }}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                title="Batal"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {canEdit && availableCloneSources.length > 0 && (
            <button
              type="button"
              onClick={() => handleOpenCloneModal()}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 border ${
                academicYear !== '2026'
                  ? 'bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-400/50 shadow-lg shadow-indigo-600/20'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
              }`}
              title={`Salin semua Unit Beruniform, Kelab & Persatuan, Sukan & Permainan serta Guru Penasihat dari Sesi ${academicYear !== '2026' ? '2026' : availableCloneSources[0]} ke Sesi ${academicYear}`}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>
                {academicYear !== '2026'
                  ? 'Salin dari Sesi 2026'
                  : `Salin dari Sesi ${availableCloneSources[0]}`}
              </span>
            </button>
          )}

          {/* Category Tabs */}
          <div className="flex bg-slate-950 p-1.5 rounded-2xl border border-slate-800 shrink-0">
            <button
              onClick={() => setSelectedCategory('uniform')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'uniform'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Unit Beruniform
            </button>
            <button
              onClick={() => setSelectedCategory('club')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'club'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Kelab & Persatuan
            </button>
            <button
              onClick={() => setSelectedCategory('sport')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'sport'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sukan & Permainan
            </button>
          </div>
        </div>
      </div>

      {/* Actionable Prompt when a new Academic Year has no appointed Guru Penasihat yet */}
      {canEdit &&
        academicYear !== '2026' &&
        quick2026ClonePlan &&
        quick2026ClonePlan.totalUnits > 0 &&
        targetYearAppointedCount === 0 && (
          <div className="bg-indigo-950/60 border border-indigo-500/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 shrink-0">
                <Copy className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-black text-white">
                  Sesi {academicYear} belum mempunyai lantikan Guru Penasihat Kokurikulum.
                </p>
                <p className="text-[11px] text-indigo-200/80 mt-0.5">
                  Salin kesemua {quick2026ClonePlan.totalUnits} unit (
                  {quick2026ClonePlan.countsByCategory.uniform.totalUnits} Unit Beruniform,{' '}
                  {quick2026ClonePlan.countsByCategory.club.totalUnits} Kelab &amp; Persatuan,{' '}
                  {quick2026ClonePlan.countsByCategory.sport.totalUnits} Sukan &amp; Permainan) serta semua Ketua &amp; Guru Penasihat Bersama dari Sesi 2026 dalam satu klik.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleOpenCloneModal('2026')}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 shadow-lg shadow-indigo-600/25"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Salin Semua dari Sesi 2026</span>
            </button>
          </div>
        )}

      {/* Unit Selection Pills */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-400 mr-1 uppercase tracking-wider">Pilih Unit:</span>
          {categoryGroups.map(g => {
            const isSelected = g.id === selectedGroupId || g.name === selectedGroupId;
            return (
              <button
                key={g.id || g.name}
                onClick={() => setSelectedGroupId(g.id || g.name)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-white text-slate-950 shadow-md font-black'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <span>{g.name}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
              </button>
            );
          })}
          {categoryGroups.length === 0 && (
            <span className="text-xs text-slate-500 italic">Tiada unit didaftarkan dalam kategori ini.</span>
          )}
        </div>

        {canEdit && (
          <button
            onClick={() => setShowAddGroupModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Unit Baharu</span>
          </button>
        )}
      </div>

      {/* View Switcher: Committee vs Members vs Units */}
      <div className="flex border-b border-slate-800 space-x-6">
        <button
          onClick={() => setActiveTab('committee')}
          className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'committee'
              ? 'border-blue-500 text-blue-400'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Crown className="w-4 h-4" />
          <span>Carta Jawatankuasa (Guru & Murid)</span>
        </button>
        <button
          onClick={() => setActiveTab('members')}
          className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === 'members'
              ? 'border-blue-500 text-blue-400'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Senarai Ahli Berdaftar ({groupMembers.length})</span>
        </button>
      </div>

      {/* ================= TAB 1: COMMITTEE HIERARCHY ================= */}
      {activeTab === 'committee' && currentGroup && (
        <div className="space-y-6">
          {/* Action Bar */}
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <span>Struktur Organisasi & Jawatankuasa:</span>
                <span className="text-blue-400">{currentGroup.name}</span>
              </h3>
              <p className="text-xs text-slate-400">
                Sesi Persekolahan {academicYear} · Mengikut Garis Panduan Kokurikulum KPM &amp; MySG
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSuratModalMode('COMMITTEE');
                  setShowSuratModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                <ScrollText className="w-4 h-4" />
                <span>Surat Lantikan (Sesi {academicYear})</span>
              </button>
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Carta</span>
              </button>
            </div>
          </div>

          {syncBanner && (
            <div
              className={`rounded-2xl p-3.5 border flex flex-wrap items-center justify-between gap-3 text-xs font-bold ${
                syncBanner.type === 'success'
                  ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-200'
                  : 'bg-rose-950/60 border-rose-700/70 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {syncBanner.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{syncBanner.text}</span>
              </div>
              <div className="flex items-center gap-2">
                {syncBanner.type === 'success' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSuratModalMode(suratTargetTeacherKey ? 'TEACHER' : 'COMMITTEE');
                      setShowSuratModal(true);
                    }}
                    className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black cursor-pointer"
                  >
                    Buka Surat Lantikan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSyncBanner(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Section 1: Guru Penasihat */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4 mb-6">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-600/20 text-indigo-400 rounded-xl">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-white uppercase tracking-wider">
                    Jawatankuasa Guru Penasihat
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    Disegerak terus ke Master Data (Jawatankuasa &amp; Beban MySG) dan Surat Lantikan Sesi {academicYear}
                  </p>
                </div>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  {academicYear !== '2026' && (
                    <button
                      type="button"
                      onClick={() => handleOpenCloneModal('2026')}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-950/70 hover:bg-indigo-900/70 text-indigo-200 border border-indigo-600/50 rounded-xl text-xs font-bold transition cursor-pointer"
                      title="Salin semua Unit Beruniform, Kelab & Persatuan, Sukan & Permainan serta Guru Penasihat dari Sesi 2026"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin dari 2026</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={syncingMysg}
                    onClick={() => runMySGSync(committees)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-emerald-300 border border-emerald-700/50 rounded-xl text-xs font-bold transition cursor-pointer"
                    title="Segerakkan semua lantikan guru Kokurikulum sesi ini ke Master Data MySG & Surat Lantikan"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingMysg ? 'animate-spin' : ''}`} />
                    <span>{syncingMysg ? 'Menyegerak...' : 'Segerak ke MySG'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setSelectedTeacherRole(
                        currentCommitteeData?.ketuaGuruPenasihat
                          ? 'Guru Penasihat'
                          : 'Ketua Guru Penasihat'
                      );
                      setShowAssignTeacherModal(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Lantik Guru Penasihat</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Ketua Guru Penasihat Card */}
              <div className="bg-slate-950/70 border border-indigo-500/30 rounded-2xl p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-400 bg-indigo-950/80 px-2.5 py-0.5 rounded-md border border-indigo-700/50">
                      Ketua Guru Penasihat
                    </span>
                    {canEdit && currentCommitteeData?.ketuaGuruPenasihat && (
                      <button
                        onClick={() => handleRemoveTeacher(currentCommitteeData.ketuaGuruPenasihat, 'ketua')}
                        className="text-slate-500 hover:text-rose-400 transition"
                        title="Buang Lantikan"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-sm font-bold text-white mt-2">
                    {currentCommitteeData?.ketuaGuruPenasihat || (
                      <span className="text-slate-500 italic font-normal">Belum Dilantik</span>
                    )}
                  </p>
                </div>
                <div className="text-[10px] text-slate-500 mt-3 pt-2 border-t border-slate-900">
                  Bertanggungjawab penuh bagi perancangan modul & laporan
                </div>
              </div>

              {/* Guru Penasihat List Cards */}
              <div className="md:col-span-2 bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 bg-slate-800 px-2.5 py-0.5 rounded-md">
                  Guru Penasihat Bersama ({currentCommitteeData?.guruPenasihat?.length || 0})
                </span>
                <div className="mt-3 flex flex-wrap gap-2">
                  {currentCommitteeData?.guruPenasihat && currentCommitteeData.guruPenasihat.length > 0 ? (
                    currentCommitteeData.guruPenasihat.map((tName: string) => (
                      <div
                        key={tName}
                        className="flex items-center gap-2 px-3 py-1.5 bg-slate-850 bg-slate-900 border border-slate-700 rounded-xl text-xs font-semibold text-slate-200"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-indigo-400" />
                        <span>{tName}</span>
                        {canEdit && (
                          <button
                            onClick={() => handleRemoveTeacher(tName, 'penasihat')}
                            className="text-slate-400 hover:text-rose-400 ml-1 transition"
                            title="Buang"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500 italic">Tiada guru penasihat tambahan dilantik.</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Jawatankuasa Murid */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-md">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-600/20 text-amber-400 rounded-xl">
                  <Crown className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-white uppercase tracking-wider">
                    Jawatankuasa Pemimpin Murid
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    Dipilih semasa Mesyuarat Agung Tahunan unit (KPM Perjumpaan 1)
                  </p>
                </div>
              </div>

              {canEdit && (
                <button
                  onClick={() => setShowAssignStudentModal(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>Lantik Jawatan Murid</span>
                </button>
              )}
            </div>

            {/* Core Leadership Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Pengerusi */}
              <div className="bg-slate-950/70 border border-amber-500/30 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-amber-400 bg-amber-950/70 px-2 py-0.5 rounded border border-amber-700/50">
                    Pengerusi
                  </span>
                  {canEdit && currentCommitteeData?.pengerusi && (
                    <button
                      onClick={() => handleRemoveStudentRole('pengerusi')}
                      className="text-slate-500 hover:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-2">
                  <p className="text-sm font-bold text-white">
                    {currentCommitteeData?.pengerusi?.name || <span className="text-slate-500 italic font-normal">Belum Dilantik</span>}
                  </p>
                  {currentCommitteeData?.pengerusi?.class && (
                    <p className="text-[11px] text-slate-400 mt-0.5">Kelas: {currentCommitteeData.pengerusi.class}</p>
                  )}
                </div>
              </div>

              {/* Naib Pengerusi */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                    Naib Pengerusi
                  </span>
                  {canEdit && currentCommitteeData?.naibPengerusi && (
                    <button
                      onClick={() => handleRemoveStudentRole('naibPengerusi')}
                      className="text-slate-500 hover:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-2">
                  <p className="text-sm font-bold text-white">
                    {currentCommitteeData?.naibPengerusi?.name || <span className="text-slate-500 italic font-normal">Belum Dilantik</span>}
                  </p>
                  {currentCommitteeData?.naibPengerusi?.class && (
                    <p className="text-[11px] text-slate-400 mt-0.5">Kelas: {currentCommitteeData.naibPengerusi.class}</p>
                  )}
                </div>
              </div>

              {/* Setiausaha */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                    Setiausaha
                  </span>
                  {canEdit && currentCommitteeData?.setiausaha && (
                    <button
                      onClick={() => handleRemoveStudentRole('setiausaha')}
                      className="text-slate-500 hover:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-2">
                  <p className="text-sm font-bold text-white">
                    {currentCommitteeData?.setiausaha?.name || <span className="text-slate-500 italic font-normal">Belum Dilantik</span>}
                  </p>
                  {currentCommitteeData?.setiausaha?.class && (
                    <p className="text-[11px] text-slate-400 mt-0.5">Kelas: {currentCommitteeData.setiausaha.class}</p>
                  )}
                </div>
              </div>

              {/* Penolong Setiausaha */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                    Penolong Setiausaha
                  </span>
                  {canEdit && currentCommitteeData?.penolongSetiausaha && (
                    <button
                      onClick={() => handleRemoveStudentRole('penolongSetiausaha')}
                      className="text-slate-500 hover:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-2">
                  <p className="text-sm font-bold text-white">
                    {currentCommitteeData?.penolongSetiausaha?.name || <span className="text-slate-500 italic font-normal">Belum Dilantik</span>}
                  </p>
                  {currentCommitteeData?.penolongSetiausaha?.class && (
                    <p className="text-[11px] text-slate-400 mt-0.5">Kelas: {currentCommitteeData.penolongSetiausaha.class}</p>
                  )}
                </div>
              </div>

              {/* Bendahari */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                    Bendahari
                  </span>
                  {canEdit && currentCommitteeData?.bendahari && (
                    <button
                      onClick={() => handleRemoveStudentRole('bendahari')}
                      className="text-slate-500 hover:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-2">
                  <p className="text-sm font-bold text-white">
                    {currentCommitteeData?.bendahari?.name || <span className="text-slate-500 italic font-normal">Belum Dilantik</span>}
                  </p>
                  {currentCommitteeData?.bendahari?.class && (
                    <p className="text-[11px] text-slate-400 mt-0.5">Kelas: {currentCommitteeData.bendahari.class}</p>
                  )}
                </div>
              </div>

              {/* Penolong Bendahari */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                    Penolong Bendahari
                  </span>
                  {canEdit && currentCommitteeData?.penolongBendahari && (
                    <button
                      onClick={() => handleRemoveStudentRole('penolongBendahari')}
                      className="text-slate-500 hover:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-2">
                  <p className="text-sm font-bold text-white">
                    {currentCommitteeData?.penolongBendahari?.name || <span className="text-slate-500 italic font-normal">Belum Dilantik</span>}
                  </p>
                  {currentCommitteeData?.penolongBendahari?.class && (
                    <p className="text-[11px] text-slate-400 mt-0.5">Kelas: {currentCommitteeData.penolongBendahari.class}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Ahli Jawatankuasa (AJK) Section */}
            <div className="mt-6 pt-6 border-t border-slate-800">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-black text-slate-300 uppercase tracking-wider">
                  Ahli Jawatankuasa (AJK) & Wakil Kelas ({currentCommitteeData?.ajkList?.length || 0})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {currentCommitteeData?.ajkList && currentCommitteeData.ajkList.length > 0 ? (
                  currentCommitteeData.ajkList.map((ajk: any) => (
                    <div
                      key={ajk.studentId}
                      className="bg-slate-950/50 border border-slate-800 rounded-xl p-3 flex items-center justify-between"
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 bg-blue-950 text-blue-300 rounded border border-blue-800/60">
                            {ajk.subRole || 'AJK'}
                          </span>
                          <span className="text-[10px] text-slate-400">{ajk.class}</span>
                        </div>
                        <p className="text-xs font-bold text-white mt-1">{ajk.name}</p>
                      </div>
                      {canEdit && (
                        <button
                          onClick={() => handleRemoveStudentRole('ajk', ajk.studentId)}
                          className="text-slate-500 hover:text-rose-400 transition"
                          title="Buang AJK"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="col-span-full py-4 text-center text-xs text-slate-500 italic">
                    {canEdit
                      ? 'Tiada AJK tambahan dilantik. Klik "Lantik Jawatan Murid" untuk menambah.'
                      : 'Tiada AJK tambahan dilantik bagi unit ini.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: ENROLLED MEMBERS ================= */}
      {activeTab === 'members' && currentGroup && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-bold text-white">
                Senarai Ahli Berdaftar: <span className="text-blue-400">{currentGroup.name}</span>
              </h3>
              <p className="text-xs text-slate-400">
                Jumlah {groupMembers.length} murid berdaftar dalam unit ini
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleExportExcel}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition shadow"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Eksport Excel</span>
              </button>
            </div>
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={memberSearch}
                onChange={e => setMemberSearch(e.target.value)}
                placeholder="Cari nama murid atau ID..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-200 outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-slate-400" />
              <select
                value={filterClass}
                onChange={e => setFilterClass(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none focus:border-blue-500"
              >
                <option value="semua">Semua Kelas</option>
                {uniqueClasses.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] font-black tracking-wider border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4">Bil</th>
                  <th className="py-3 px-4">Nama Murid</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Jantina</th>
                  <th className="py-3 px-4">Jawatan Dalam Unit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredGroupMembers.map((m, idx) => (
                  <tr key={m.student_id || idx} className="hover:bg-slate-800/40 transition">
                    <td className="py-3 px-4 font-mono text-slate-500">{idx + 1}</td>
                    <td className="py-3 px-4 font-bold text-white">{m.name}</td>
                    <td className="py-3 px-4 font-mono">{m.class}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        m.gender === 'P' ? 'bg-rose-950/80 text-rose-300' : 'bg-blue-950/80 text-blue-300'
                      }`}>
                        {m.gender === 'P' ? 'Perempuan' : 'Lelaki'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase ${
                        m.position && m.position !== 'Ahli Biasa'
                          ? 'bg-amber-950 text-amber-300 border border-amber-800/80'
                          : 'bg-slate-800 text-slate-400'
                      }`}>
                        {m.position || 'Ahli Biasa'}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredGroupMembers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500 italic">
                      Tiada ahli sepadan dengan carian.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= MODAL: ASSIGN TEACHER ================= */}
      {showAssignTeacherModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">Lantik Guru Penasihat</h3>
              <button onClick={() => setShowAssignTeacherModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase">Jawatan Guru</label>
              <select
                value={selectedTeacherRole}
                onChange={e => setSelectedTeacherRole(e.target.value as TeacherCommitteeRole)}
                className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="Ketua Guru Penasihat">Ketua Guru Penasihat</option>
                <option value="Guru Penasihat">Guru Penasihat (Bersama)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase">Pilih Guru</label>
              <select
                value={selectedTeacherName}
                onChange={e => setSelectedTeacherName(e.target.value)}
                className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="">-- Sila Pilih Guru --</option>
                {teachers.map((t, idx) => (
                  <option key={`${t.id}_${idx}`} value={t.name}>{t.name}</option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowAssignTeacherModal(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 text-xs font-bold rounded-xl"
              >
                Batal
              </button>
              <button
                onClick={handleAssignTeacher}
                disabled={!selectedTeacherName}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
              >
                Simpan Lantikan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ASSIGN STUDENT ================= */}
      {showAssignStudentModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">Lantik Jawatan Pemimpin Murid</h3>
              <button onClick={() => setShowAssignStudentModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase">Jawatan Murid</label>
              <select
                value={assignStudentRole}
                onChange={e => setAssignStudentRole(e.target.value as StudentCommitteeRole)}
                className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="Pengerusi">Pengerusi</option>
                <option value="Naib Pengerusi">Naib Pengerusi</option>
                <option value="Setiausaha">Setiausaha</option>
                <option value="Penolong Setiausaha">Penolong Setiausaha</option>
                <option value="Bendahari">Bendahari</option>
                <option value="Penolong Bendahari">Penolong Bendahari</option>
                <option value="AJK">AJK (Ahli Jawatankuasa)</option>
              </select>
            </div>

            {assignStudentRole === 'AJK' && (
              <div>
                <label className="text-[11px] font-bold text-slate-400 uppercase">Pengkhususan AJK (Pilihan)</label>
                <input
                  type="text"
                  placeholder="cth: AJK Tahun 6 / AJK Peralatan / AJK Disiplin"
                  value={assignStudentSubRole}
                  onChange={e => setAssignStudentSubRole(e.target.value)}
                  className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase">Pilih Murid (Daripada Senarai Ahli)</label>
              <select
                value={assignStudentId}
                onChange={e => setAssignStudentId(e.target.value)}
                className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="">-- Sila Pilih Murid --</option>
                {groupMembers.map(m => (
                  <option key={m.student_id} value={m.student_id}>
                    {m.name} ({m.class || '-'})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowAssignStudentModal(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 text-xs font-bold rounded-xl"
              >
                Batal
              </button>
              <button
                onClick={handleAssignStudentRole}
                disabled={!assignStudentId}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
              >
                Sahkan Jawatan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: CREATE UNIT ================= */}
      {showAddGroupModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">Tambah Unit Kokurikulum Baharu</h3>
              <button onClick={() => setShowAddGroupModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase">Kategori</label>
              <div className="text-xs font-bold text-blue-400 mt-1 capitalize">
                {selectedCategory === 'uniform' ? 'Unit Beruniform' : selectedCategory === 'club' ? 'Kelab & Persatuan' : 'Sukan & Permainan'}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase">Nama Unit</label>
              <input
                type="text"
                placeholder="cth: Pengakap Kanak-Kanak"
                value={newGroupName}
                onChange={e => setNewGroupName(e.target.value)}
                className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowAddGroupModal(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 text-xs font-bold rounded-xl"
              >
                Batal
              </button>
              <button
                onClick={handleCreateGroup}
                disabled={!newGroupName.trim()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
              >
                Tambah
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: SURAT LANTIKAN KOKURIKULUM & MYSG ================= */}
      {showSuratModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-slate-50 rounded-3xl border border-slate-300 shadow-2xl max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0 print:hidden">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
                  <ScrollText className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                    Surat Lantikan Kokurikulum &amp; MySG · Sesi {academicYear}
                  </div>
                  <h4 className="text-sm sm:text-base font-black">
                    {schoolSettings?.schoolName || tenantSchoolName} ({activeSchoolCode || 'YCC3404'})
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSuratModal(false)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white text-xs font-black flex items-center gap-1 cursor-pointer transition"
              >
                <X className="w-4 h-4" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1">
              <ModuleSuratLantikan
                schoolSettings={schoolSettings}
                personnel={personnelProfiles}
                academicYear={academicYear}
                schoolCode={activeSchoolCode || 'YCC3404'}
                schoolName={schoolSettings?.schoolName || tenantSchoolName}
                initialViewMode={suratModalMode}
                initialTeacherKey={suratTargetTeacherKey || currentCommitteeData?.ketuaGuruPenasihat || ''}
                initialCommitteeKey={CATEGORY_TO_MYSG_INDUK[currentGroup?.category || selectedCategory]}
              />
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: SALIN UNIT & GURU PENASIHAT DARI SESI LAIN ================= */}
      {showCloneModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-3xl w-full shadow-2xl space-y-5 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-indigo-600/20 text-indigo-300 border border-indigo-500/30">
                  <Copy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">
                    Salin Semua Unit &amp; Guru Penasihat ke Sesi {academicYear}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Menyalin kesemua Unit Beruniform, Kelab &amp; Persatuan, Sukan &amp; Permainan serta Ketua &amp; Guru Penasihat Bersama dan menyegerakkan terus ke MySG &amp; Carta Organisasi.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCloneModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Source year + Mode controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0">
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1.5">
                  Sumber Sesi (Salin Dari)
                </label>
                <select
                  value={cloneSourceYear}
                  onChange={(e) => {
                    const nextSrc = e.target.value;
                    setCloneSourceYear(nextSrc);
                    void loadSourceMysgForYear(nextSrc);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-amber-300 outline-none"
                >
                  {availableCloneSources.map((yr) => (
                    <option key={yr} value={yr}>
                      Sesi {yr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1.5">
                  Mod Penyalinan Guru Penasihat
                </label>
                <select
                  value={cloneMode}
                  onChange={(e) => setCloneMode(e.target.value as 'overwrite' | 'fill-empty')}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none"
                >
                  <option value="overwrite">Salin &amp; gantikan semua lantikan guru</option>
                  <option value="fill-empty">Lengkapkan unit yang masih kosong sahaja</option>
                </select>
              </div>
            </div>

            {/* 3-Category Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
              {(
                [
                  { key: 'uniform', label: 'Unit Beruniform', color: 'border-blue-500/40 bg-blue-950/30 text-blue-300' },
                  { key: 'club', label: 'Kelab & Persatuan', color: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300' },
                  { key: 'sport', label: 'Sukan & Permainan', color: 'border-amber-500/40 bg-amber-950/30 text-amber-300' },
                ] as const
              ).map((cat) => {
                const stat = activeClonePlan.countsByCategory[cat.key];
                return (
                  <div key={cat.key} className={`rounded-2xl border p-3 ${cat.color}`}>
                    <div className="text-[11px] font-black uppercase tracking-wider">{cat.label}</div>
                    <div className="text-lg font-black text-white mt-1">{stat.totalUnits} Unit</div>
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      {stat.ketuaCount} Ketua · {stat.coAdvisorCount} Penasihat Bersama
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Unit-by-unit Preview List */}
            <div className="flex-1 overflow-y-auto bg-slate-950/60 border border-slate-800 rounded-2xl p-3 space-y-2 min-h-[160px]">
              {loadingSourceMysg ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Memuatkan rekod Sesi {cloneSourceYear}...
                </div>
              ) : activeClonePlan.units.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 italic">
                  Tiada unit atau rekod Guru Penasihat ditemui dalam Sesi {cloneSourceYear}.
                </div>
              ) : (
                activeClonePlan.units.map((u) => {
                  const catBadge =
                    u.category === 'uniform'
                      ? { label: 'Unit Beruniform', cls: 'bg-blue-950 text-blue-300 border-blue-700/60' }
                      : u.category === 'club'
                      ? { label: 'Kelab & Persatuan', cls: 'bg-emerald-950 text-emerald-300 border-emerald-700/60' }
                      : { label: 'Sukan & Permainan', cls: 'bg-amber-950 text-amber-300 border-amber-700/60' };
                  return (
                    <div
                      key={`${u.category}:${u.unitName}`}
                      className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${catBadge.cls}`}>
                            {catBadge.label}
                          </span>
                          <span className="text-xs font-black text-white">{u.unitName}</span>
                          {u.needsCreateGroup && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/50">
                              + Daftar Unit ke {academicYear}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-300 mt-1 space-y-0.5">
                          <div>
                            <span className="text-slate-500 font-bold">Ketua: </span>
                            {u.mergedKetua ? (
                              <span className="font-bold text-indigo-300">{u.mergedKetua}</span>
                            ) : (
                              <span className="italic text-slate-500">Tiada dalam Sesi {cloneSourceYear}</span>
                            )}
                          </div>
                          {u.mergedCoAdvisors.length > 0 && (
                            <div>
                              <span className="text-slate-500 font-bold">Penasihat Bersama: </span>
                              <span className="text-slate-200">{u.mergedCoAdvisors.join(', ')}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0">
                        {u.willUpdateCommittee || u.needsCreateGroup ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 text-[10px] font-black">
                            <Check className="w-3 h-3" />
                            <span>Akan Disalin</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-800 text-slate-400 text-[10px] font-bold">
                            {u.sourceKetua || u.sourceCoAdvisors.length > 0
                              ? 'Sudah Sedia Ada'
                              : 'Tiada Lantikan'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800 shrink-0">
              <div className="text-[11px] text-slate-400">
                Jumlah disalin: <strong className="text-white">{activeClonePlan.totalUnits} unit</strong> ·{' '}
                <strong className="text-indigo-300">{activeClonePlan.totalUpdatesNeeded} kemas kini</strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCloneModal(false)}
                  disabled={cloningYear}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleExecuteCloneFromSourceYear}
                  disabled={cloningYear || loadingSourceMysg || activeClonePlan.totalUnits === 0}
                  className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-black rounded-xl cursor-pointer shadow-lg shadow-indigo-600/30"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>
                    {cloningYear
                      ? 'Menyalin & Menyegerak...'
                      : `Salin Semua (${activeClonePlan.totalUnits} Unit) & Segerak MySG`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
