import assert from 'node:assert/strict';
import {
  canAssignYear1Period4,
  getFridayTasmikSlotMeta,
  getDayPeriodConfig,
  computeScheduleSignature,
  isSignificantlyDifferentFromPrevious,
  resetScheduleSignature,
} from '../src/utils/timetableEngine';
import { generateAutoSchedule } from '../src/components/Timetable/autoScheduler';
import { buildDefaultCurriculumMatrix, getDefaultClassTeachers } from '../src/constants/defaultCurriculumMatrix';

console.log('--- TEST 1: canAssignYear1Period4 ---');

assert.equal(
  canAssignYear1Period4(2, 4, 'BC', 'T1', []),
  true,
  'Year 2 should not be restricted by Year 1 rule'
);
assert.equal(
  canAssignYear1Period4(1, 3, 'BC', 'T1', []),
  true,
  'Year 1 Period 3 should not be restricted'
);

const existingP4 = [
  { day: 'ISNIN', subjectCode: 'BC', teacherId: 'T1' },
  { day: 'SELASA', subjectCode: 'BM', teacherId: 'T2' },
];

assert.equal(
  canAssignYear1Period4(1, 4, 'MT', 'T1', existingP4, true),
  false,
  'Strict mode: same teacher T1 should be rejected'
);
assert.equal(
  canAssignYear1Period4(1, 4, 'BC', 'T3', existingP4, true),
  false,
  'Strict mode: same subject BC should be rejected'
);
assert.equal(
  canAssignYear1Period4(1, 4, 'MT', 'T3', existingP4, true),
  true,
  'Strict mode: new teacher T3 and new subject MT should be accepted'
);
assert.equal(
  canAssignYear1Period4(1, 4, 'MT', 'T1', existingP4, false),
  true,
  'Fallback mode: teacher with count=1 can be assigned again (< 2)'
);

const existingP4WithTwoT1 = [
  { day: 'ISNIN', subjectCode: 'BC', teacherId: 'T1' },
  { day: 'SELASA', subjectCode: 'BM', teacherId: 'T2' },
  { day: 'RABU', subjectCode: 'MT', teacherId: 'T1' },
];
assert.equal(
  canAssignYear1Period4(1, 4, 'BI', 'T1', existingP4WithTwoT1, false),
  false,
  'Fallback mode: teacher with count=2 must be rejected'
);
console.log('✅ canAssignYear1Period4 passed all tests!');

console.log('\n--- TEST 2: Unified Bell Friday & Tasmik Slot Rules ---');
// Friday has NO Tasmik; T1-T6 uniformly run through W8 (11:45, including T2-T3 Klinik and T1 W5 BI + PKAR 15m)
for (const grade of [1, 2, 3, 4, 5, 6]) {
  const meta = getFridayTasmikSlotMeta(grade);
  const friCfg = getDayPeriodConfig('JUMAAT', grade);
  assert.equal(meta.isManualTasmik, false, `Tahun ${grade} Friday must not have manual Tasmik`);
  assert.equal(friCfg.tasmikManualPeriod, 0, `Tahun ${grade} Friday tasmikManualPeriod must be 0`);
  assert.equal(friCfg.teachingPeriods, 8, `Tahun ${grade} Friday must have 8 periods ending 11:45`);
  assert.equal(meta.periodNumber, 9);
}
console.log('✅ Friday W8 and no-Friday-Tasmik rules passed all tests!');

console.log('\n--- TEST 3: computeScheduleSignature & isSignificantlyDifferentFromPrevious ---');
resetScheduleSignature();

const dummyLessonsA = [
  { classId: 'T1', day: 'ISNIN', periodNumber: 1, subjectCode: 'BC', countsAsClassPeriod: true },
  { classId: 'T1', day: 'ISNIN', periodNumber: 2, subjectCode: 'BC', countsAsClassPeriod: true },
  { classId: 'T1', day: 'SELASA', periodNumber: 1, subjectCode: 'PN', countsAsClassPeriod: true },
  { classId: 'T1', day: 'RABU', periodNumber: 1, subjectCode: 'MT', countsAsClassPeriod: true },
  { classId: 'T1', day: 'KHAMIS', periodNumber: 1, subjectCode: 'BI', countsAsClassPeriod: true },
];

const sigA = computeScheduleSignature(dummyLessonsA);
assert.equal(!sigA.includes('PN'), true, 'Signature must exclude PN');
assert.equal(sigA.includes('T1_ISNIN_P1:BC'), true, 'Signature must contain regular lessons');
assert.equal(isSignificantlyDifferentFromPrevious(dummyLessonsA), true, 'First schedule should return true');
assert.equal(isSignificantlyDifferentFromPrevious(dummyLessonsA), false, 'Identical schedule should return false');

const dummyLessonsB = [
  { classId: 'T1', day: 'ISNIN', periodNumber: 1, subjectCode: 'SN', countsAsClassPeriod: true },
  { classId: 'T1', day: 'ISNIN', periodNumber: 2, subjectCode: 'SN', countsAsClassPeriod: true },
  { classId: 'T1', day: 'SELASA', periodNumber: 1, subjectCode: 'PN', countsAsClassPeriod: true },
  { classId: 'T1', day: 'RABU', periodNumber: 1, subjectCode: 'PJ', countsAsClassPeriod: true },
  { classId: 'T1', day: 'KHAMIS', periodNumber: 1, subjectCode: 'BI', countsAsClassPeriod: true },
];
assert.equal(isSignificantlyDifferentFromPrevious(dummyLessonsB), true, 'Significantly different schedule should return true');
console.log('✅ Schedule signature comparison passed all tests!');

console.log('\n--- TEST 4: 6-Step Auto Scheduler (PJ #1, PM/PAI #2, Fixed Klinik ISNIN_W11/SELASA_W11/JUMAAT_W8) ---');
const defaultMatrix = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
const defaultTeachers = getDefaultClassTeachers(true);
resetScheduleSignature();

const res1 = generateAutoSchedule(defaultMatrix, defaultTeachers, '2027', 0);
assert.equal(res1.unplaced.length, 0, 'Run 1 should have 0 unplaced');
assert.equal(res1.clashes.length, 0, 'Run 1 should have 0 clashes');

const isDiff1 = isSignificantlyDifferentFromPrevious(res1.grid);
assert.equal(isDiff1, true);

const res2 = generateAutoSchedule(defaultMatrix, defaultTeachers, '2027', 1);
assert.equal(res2.unplaced.length, 0, 'Run 2 should have 0 unplaced');
assert.equal(res2.clashes.length, 0, 'Run 2 should have 0 clashes');
assert.equal(isSignificantlyDifferentFromPrevious(res2.grid), true, 'Run 2 should differ significantly from Run 1');

// Check Fixed Klinik Slots for T2-T6: ANY non-T1 Klinik cell MUST strictly reside in ISNIN W11, SELASA W11, or JUMAAT W8
const ALLOWED_KLINIK_KEYS = new Set(['ISNIN_W11', 'SELASA_W11', 'JUMAAT_W8']);
for (const g of [2, 3, 4, 5, 6]) {
  for (const d of ['ISNIN', 'SELASA', 'RABU', 'KHAMIS', 'JUMAAT'] as const) {
    const dayObj = res2.grid[g]?.[d] || {};
    for (const [slotId, cell] of Object.entries(dayObj)) {
      if (cell && cell.subjectCode?.toUpperCase().startsWith('KLI')) {
        assert.equal(
          ALLOWED_KLINIK_KEYS.has(`${d}_${slotId}`),
          true,
          `T.${g} Klinik (${cell.subjectCode}) must only be in ISNIN_W11, SELASA_W11, or JUMAAT_W8; found at ${d}_${slotId}`
        );
      }
    }
  }
}

// Verify Year 1 Mon–Thu W5 (Klinik + PKAR) rotation & Friday W5 (BI) + PKAR (09:30-09:45 JW)
const y1MonThuW5Teachers = ['ISNIN', 'SELASA', 'RABU', 'KHAMIS'].map((d) => {
  return (res2.grid as any)[1]?.[d]?.['W5']?.teacherCode || '';
}).filter(Boolean);
const distinctY1W5Teachers = new Set(y1MonThuW5Teachers);
assert.ok(distinctY1W5Teachers.size >= 4, 'Year 1 Mon–Thu W5 should have 4 distinct Klinik+PKAR teachers');

assert.equal(
  (res2.grid as any)[1]?.['JUMAAT']?.['W5']?.subjectCode,
  'BI',
  'Year 1 Friday W5 (09:00-09:30) MUST be BI'
);
assert.equal(
  (res2.grid as any)[1]?.['JUMAAT']?.['PKAR']?.subjectCode,
  'PKAR',
  'Year 1 Friday PKAR (09:30-09:45) MUST be PKAR'
);
assert.equal(
  (res2.grid as any)[1]?.['JUMAAT']?.['PKAR']?.teacherCode,
  'JW',
  'Year 1 Friday PKAR MUST be assigned to JW'
);
assert.equal(
  (res2.grid as any)[1]?.['JUMAAT']?.['PKAR']?.periodLength,
  0.5,
  'Year 1 Friday PKAR MUST be 0.5 waktu (15m)'
);

console.log('\n🎉 ALL TESTS PASSED SUCCESSFULLY! 🎉');
