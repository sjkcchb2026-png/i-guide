import assert from 'node:assert/strict';
import {
  auditScheduleWorkload,
  classifyTeacherAdminTier,
  generateAutoSchedule,
  resetScheduleSignature,
} from '../src/components/Timetable/autoScheduler';
import { DAYS_OF_WEEK } from '../src/components/Timetable/types';
import {
  buildDefaultCurriculumMatrix,
  getDefaultClassTeachers,
} from '../src/constants/defaultCurriculumMatrix';
import { SubjectAllocationRow } from '../src/components/Timetable/SchoolTimetableMatrix';

console.log('================================================================');
console.log('iSEPADU AI — 6-TIER PRIORITY, NON-CROSS-RECESS & CONSEC-5 TEST');
console.log('================================================================\n');

// --------------------------------------------------------------------------
// 1. Role Tier Classification Unit Tests
// --------------------------------------------------------------------------
console.log('[TEST 1] Verifying teacher administrative role tier classification...');
assert.equal(classifyTeacherAdminTier('TYM'), 'PRINCIPAL', 'Official GB (TYM) must classify as PRINCIPAL');
assert.equal(classifyTeacherAdminTier('HHH'), 'VICE_PRINCIPAL', 'Official PK 1 (HHH) must classify as VICE_PRINCIPAL');
assert.equal(classifyTeacherAdminTier('TKI'), 'VICE_PRINCIPAL', 'Official PK HEM (TKI) must classify as VICE_PRINCIPAL');
assert.equal(classifyTeacherAdminTier('JW'), 'VICE_PRINCIPAL', 'Official PK KK (JW) must classify as VICE_PRINCIPAL');
assert.equal(classifyTeacherAdminTier('LCI'), 'REGULAR', 'Regular teacher LCI must classify as REGULAR');
assert.equal(classifyTeacherAdminTier('MFA'), 'REGULAR', 'Regular teacher MFA must classify as REGULAR');
assert.equal(classifyTeacherAdminTier('TYM/LCI'), 'PRINCIPAL', 'Co-teaching involving PRINCIPAL inherits PRINCIPAL');
assert.equal(classifyTeacherAdminTier('HHH/LCI'), 'VICE_PRINCIPAL', 'Co-teaching involving VP inherits VICE_PRINCIPAL');

const customPositions: Record<string, string> = {
  ALPHA: 'Guru Besar',
  BETA: 'Penolong Kanan Pentadbiran',
  GAMMA: 'PK Kokurikulum',
  DELTA: 'Guru Akademik',
};
assert.equal(classifyTeacherAdminTier('ALPHA', customPositions), 'PRINCIPAL');
assert.equal(classifyTeacherAdminTier('BETA', customPositions), 'VICE_PRINCIPAL');
assert.equal(classifyTeacherAdminTier('GAMMA', customPositions), 'VICE_PRINCIPAL');
assert.equal(classifyTeacherAdminTier('DELTA', customPositions), 'REGULAR');
console.log('  ✓ PASSED role classification tests');

// --------------------------------------------------------------------------
// 2. Full Default School 2027 & 2026 Multi-Seed Verification
// --------------------------------------------------------------------------
resetScheduleSignature();
for (const year of ['2027', '2026'] as const) {
  console.log(`\n[TEST 2 - ${year}] Running 3 full-school seeds checking anchors, PJ, PM/PAI, 0 gaps, 0 clashes & consec-5...`);
  const matrix = buildDefaultCurriculumMatrix(year, { includeLegacyTeachers: true });
  const classTeachers = getDefaultClassTeachers(true);
  const activeTeachers = Array.from(
    new Set(matrix.flatMap((r) => [...Object.values(r.teachers || {}), ...Object.values(r.secondaryTeachers || {})]))
  ).filter(Boolean);

  for (let seed = 0; seed < 3; seed++) {
    const res = generateAutoSchedule(matrix, classTeachers, year, seed);
    if (year === '2027') {
      assert.equal(res.unplaced.length, 0, `${year} seed ${seed}: unplaced=${res.unplaced.join(', ')}`);
    } else {
      const nonT1 = res.unplaced.filter((u) => !u.startsWith('T.1 '));
      assert.equal(nonT1.length, 0, `${year} seed ${seed}: T.2-T.6 unplaced=${nonT1.join(', ')}`);
      assert.ok(res.unplaced.length <= 3, `${year} seed ${seed}: unplaced=${res.unplaced.join(', ')}`);
    }
    assert.equal(res.clashes.length, 0, `${year} seed ${seed}: clashes=${res.clashes.length}`);

    // Fixed anchor checks: SELASA W1 PN across T.1-T.6
    for (let g = 1; g <= 6; g++) {
      assert.equal(res.grid[g]['SELASA']['W1']?.subjectCode, 'PN', `${year} T.${g} SELASA W1 must be PN`);
      assert.equal(res.grid[g]['SELASA']['W1']?.isLocked, true, `${year} T.${g} SELASA W1 PN must be locked`);
    }

    // 2027 Tahun 1 Mon-Thu W5 Klinik/PKAR & MEMBACA anchors + Friday 07:00 BI W5 + 09:30 PKAR + W8
    if (year === '2027') {
      for (const day of DAYS_OF_WEEK) {
        if (day === 'JUMAAT') {
          assert.equal(res.grid[1][day]['MEMBACA'] ?? null, null, '2027 T.1 JUMAAT must NOT have MEMBACA/KEROHANIAN (starts 07:00)');
          const w5 = res.grid[1][day]['W5'];
          assert.equal(w5?.subjectCode, 'BI', '2027 T.1 JUMAAT W5 (09:00-09:30) MUST be BI');
          assert.equal(w5?.isLocked, true, '2027 T.1 JUMAAT W5 BI must be locked');
          const pkar = res.grid[1][day]['PKAR'];
          assert.equal(pkar?.subjectCode, 'PKAR', '2027 T.1 JUMAAT PKAR (09:30-09:45) must exist');
          assert.equal(pkar?.teacherCode, 'JW', '2027 T.1 JUMAAT PKAR must be taught by JW');
          assert.equal(pkar?.periodLength, 0.5, '2027 T.1 JUMAAT PKAR must be 0.5w');
          assert.ok(pkar?.isAutoPKAR && pkar?.isLocked, '2027 T.1 JUMAAT PKAR must be autoPKAR & locked');
          assert.ok(res.grid[1][day]['W8']?.subjectCode, '2027 T.1 JUMAAT W8 (11:15-11:45) must be scheduled');
        } else {
          const w5 = res.grid[1][day]['W5'];
          assert.ok(w5?.subjectCode?.includes('PKAR') && w5?.isAutoPKAR && w5?.isLocked, `2027 T.1 ${day} W5 must have locked PKAR anchor`);
          assert.equal(res.grid[1][day]['MEMBACA']?.subjectCode, 'MEMBACA', `2027 T.1 ${day} must have MEMBACA anchor`);
        }
      }
    }

    const audit = auditScheduleWorkload(res.grid, activeTeachers, year);
    console.log(
      `  ${year} seed ${seed}: unplaced=${res.unplaced.length} | clashes=${res.clashes.length} | gaps=${audit.middleGaps} | pmCross=${audit.pmPaiCrossRecessCount} | pmViol=${audit.pmPaiBlockViolations} | frag=${audit.fragmentedSubjectViolations} | consec5=${audit.consecutive5PlusViolations} | pkPj=${audit.pkNotSameDayAsPjViolations}`
    );

    assert.equal(audit.middleGaps, 0, `${year} seed ${seed}: middleGaps must be 0`);
    assert.equal(audit.teachersOver8, 0, `${year} seed ${seed}: teachersOver8 must be 0`);
    assert.equal(audit.teachersExceedingOver7Limit, 0, `${year} seed ${seed}: teachersExceedingOver7Limit must be 0`);
    assert.equal(audit.pjSlotViolations, 0, `${year} seed ${seed}: pjSlotViolations must be 0`);
    assert.equal(audit.pjConsecutiveViolations, 0, `${year} seed ${seed}: pjConsecutiveViolations must be 0`);
    assert.equal(audit.pkNotSameDayAsPjViolations, 0, `${year} seed ${seed}: pkNotSameDayAsPjViolations must be 0`);
    assert.equal(audit.pmPaiBlockViolations, 0, `${year} seed ${seed}: pmPaiBlockViolations must be 0`);
    assert.equal(audit.pmPaiCrossRecessCount, 0, `${year} seed ${seed}: PM/PAI must NEVER cross Recess`);
    assert.equal(audit.fragmentedSubjectViolations, 0, `${year} seed ${seed}: fragmentedSubjectViolations must be 0`);
    assert.equal(audit.consecutive5PlusViolations, 0, `${year} seed ${seed}: consecutive5PlusViolations must be 0`);
  }
}

// --------------------------------------------------------------------------
// 3. Cross-Grade Unblock + Custom teacherPositions Test
// --------------------------------------------------------------------------
console.log('\n[TEST 3] Verifying custom teacherPositions & cross-grade unblock under tight schedule...');
{
  const tightMatrix: SubjectAllocationRow[] = [
    { id: 'pn', category: 'COMMON', subjectCode: 'PN', subjectName: 'PN', periods: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 }, teachers: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' } },
    { id: 'pj', category: 'COMMON', subjectCode: 'PJ', subjectName: 'PJ', periods: { 1: 3, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 }, teachers: { 1: 'VP1', 2: 'VP1', 3: 'VP1', 4: 'REG1', 5: 'REG1', 6: 'REG2' } },
    { id: 'pk', category: 'COMMON', subjectCode: 'PK', subjectName: 'PK', periods: { 1: 0, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 }, teachers: { 1: '', 2: 'VP1', 3: 'VP1', 4: 'REG1', 5: 'REG1', 6: 'REG2' } },
    { id: 'pm', category: 'COMMON', subjectCode: 'PM', subjectName: 'PM', periods: { 1: 4, 2: 4, 3: 4, 4: 5, 5: 5, 6: 5 }, teachers: { 1: 'REG3', 2: 'REG4', 3: 'REG3', 4: 'REG4', 5: 'REG5', 6: 'REG5' } },
    { id: 'pai', category: 'COMMON', subjectCode: 'PAI', subjectName: 'PAI', periods: { 1: 4, 2: 4, 3: 4, 4: 5, 5: 5, 6: 5 }, teachers: { 1: 'UST1', 2: 'UST1', 3: 'UST1', 4: 'UST1', 5: 'UST1', 6: 'UST1' } },
    { id: 'bc', category: 'COMMON', subjectCode: 'BC', subjectName: 'BC', periods: { 1: 12, 2: 12, 3: 12, 4: 10, 5: 10, 6: 10 }, teachers: { 1: 'REG6', 2: 'REG7', 3: 'REG8', 4: 'GB1', 5: 'REG6', 6: 'REG7' } },
    { id: 'bm', category: 'COMMON', subjectCode: 'BM', subjectName: 'BM', periods: { 1: 10, 2: 10, 3: 10, 4: 8, 5: 8, 6: 8 }, teachers: { 1: 'VP2', 2: 'REG3', 3: 'REG4', 4: 'REG9', 5: 'REG9', 6: 'REG10' } },
    { id: 'bi', category: 'COMMON', subjectCode: 'BI', subjectName: 'BI', periods: { 1: 4, 2: 5, 3: 5, 4: 6, 5: 6, 6: 6 }, teachers: { 1: 'REG10', 2: 'REG11', 3: 'REG11', 4: 'REG12', 5: 'REG12', 6: 'REG11' } },
    { id: 'mt', category: 'COMMON', subjectCode: 'MT', subjectName: 'MT', periods: { 1: 7, 2: 6, 3: 6, 4: 6, 5: 6, 6: 6 }, teachers: { 1: 'REG2', 2: 'REG8', 3: 'REG2', 4: 'VP2', 5: 'VP2', 6: 'VP2' } },
    { id: 'am', category: 'KP2027_ONLY', subjectCode: 'AM', subjectName: 'AM', periods: { 1: 5, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }, teachers: { 1: 'REG1', 2: '', 3: '', 4: '', 5: '', 6: '' }, secondaryTeachers: { 1: 'REG5', 2: '', 3: '', 4: '', 5: '', 6: '' } },
    { id: 'sn', category: 'KSSR_LEGACY', subjectCode: 'SN', subjectName: 'SN', periods: { 1: 0, 2: 3, 3: 3, 4: 4, 5: 4, 6: 4 }, teachers: { 1: '', 2: 'REG1', 3: 'REG1', 4: 'REG1', 5: 'REG5', 6: 'REG5' } },
    { id: 'sej', category: 'COMMON', subjectCode: 'SEJ', subjectName: 'SEJ', periods: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 2, 6: 2 }, teachers: { 1: '', 2: '', 3: '', 4: 'REG8', 5: 'REG8', 6: 'REG2' } },
    { id: 'rbt', category: 'COMMON', subjectCode: 'RBT', subjectName: 'RBT', periods: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 2, 6: 2 }, teachers: { 1: '', 2: '', 3: '', 4: 'REG10', 5: 'REG4', 6: 'REG3' } },
    { id: 'psv', category: 'COMMON', subjectCode: 'PSV', subjectName: 'PSV', periods: { 1: 0, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 }, teachers: { 1: '', 2: 'REG9', 3: 'REG7', 4: 'REG6', 5: 'REG6', 6: 'REG9' } },
    { id: 'mz', category: 'COMMON', subjectCode: 'MZ', subjectName: 'MZ', periods: { 1: 0, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 }, teachers: { 1: '', 2: 'REG12', 3: 'REG12', 4: 'REG2', 5: 'REG1', 6: 'REG8' } },
  ];
  const posMap: Record<string, string> = {
    GB1: 'Guru Besar',
    VP1: 'PK HEM',
    VP2: 'PK Pentadbiran',
  };
  const customActive = Array.from(
    new Set(tightMatrix.flatMap((r) => [...Object.values(r.teachers || {}), ...Object.values(r.secondaryTeachers || {})]))
  ).filter(Boolean);
  const res = generateAutoSchedule(tightMatrix, {}, '2027', 7, posMap);
  const audit = auditScheduleWorkload(res.grid, customActive, '2027');
  console.log(
    `  Custom tight school: unplaced=${res.unplaced.length} | clashes=${res.clashes.length} | gaps=${audit.middleGaps} | pmCross=${audit.pmPaiCrossRecessCount} | frag=${audit.fragmentedSubjectViolations} | consec5=${audit.consecutive5PlusViolations}`
  );
  assert.equal(res.unplaced.length, 0, `Tight matrix unplaced: ${res.unplaced.join(', ')}`);
  assert.equal(res.clashes.length, 0, `Tight matrix clashes: ${res.clashes.length}`);
  assert.equal(audit.middleGaps, 0);
  assert.equal(audit.pmPaiBlockViolations, 0);
  assert.equal(audit.pmPaiCrossRecessCount, 0);
  assert.equal(audit.pkNotSameDayAsPjViolations, 0);
  assert.equal(audit.fragmentedSubjectViolations, 0);
  assert.equal(audit.teachersOver8, 0);
  assert.equal(audit.teachersExceedingOver7Limit, 0);
}

console.log('\n================================================================');
console.log('ALL 6-TIER PRIORITY, NON-CROSS-RECESS & CONSEC-5 TESTS PASSED!');
console.log('================================================================');
