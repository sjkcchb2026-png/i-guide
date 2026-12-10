import assert from 'node:assert/strict';
import {
  buildDefaultCurriculumMatrix,
  getDefaultClassTeachers,
} from '../src/constants/defaultCurriculumMatrix';
import {
  auditMatrixCompliance,
  diagnoseScheduleHealth,
  generateAutoSchedule,
  repairScheduleViolations,
  smartAutoRepairSchedule,
} from '../src/components/Timetable/autoScheduler';
import { computeUnscheduledLessons } from '../src/components/Timetable/holdingDock';
import { DAYS_OF_WEEK } from '../src/components/Timetable/types';

console.log('================================================================');
console.log('iSEPADU AI — STRICT AGIHAN MATA PELAJARAN COMPLIANCE TEST SUITE');
console.log('================================================================\n');

const classTeachers = getDefaultClassTeachers(true);

// 1. Default 2027 matrix must achieve 100% strict compliance (0 EXCESS, 0 MISSING, 0 unplaced);
//    2026 preset (whose KSSR T1 sums to 51 periods across 50 physical slots) must have 0 EXCESS and fit cleanly when balanced to <= 50 periods
{
  const matrix2027 = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
  const { grid, clashes, unplaced, validation } = generateAutoSchedule(matrix2027, classTeachers, '2027', 0);
  const comp = auditMatrixCompliance(grid, matrix2027, '2027');
  const dock = computeUnscheduledLessons(matrix2027, grid, '2027');

  assert.equal(clashes.length, 0, '2027 default schedule should have 0 clashes');
  assert.equal(unplaced.length, 0, `2027 default schedule should have 0 unplaced, got ${unplaced.join(', ')}`);
  assert.equal(validation.emptyRegularSlots.length, 0, '2027 default schedule should have 0 empty regular slots');
  assert.equal(comp.excessCount, 0, `2027 EXCESS must be 0: ${comp.summaryMessages.join('; ')}`);
  assert.equal(comp.missingCount, 0, `2027 MISSING must be 0: ${comp.summaryMessages.join('; ')}`);
  assert.equal(comp.isCompliant, true, '2027 must be strictly matrix-compliant');
  assert.equal(dock.length, 0, '2027 Holding Dock must have 0 missing cards');
  console.log('✓ 1.2027: Official 2027 preset is 100% matrix-compliant (0 excess, 0 missing, 0 clashes)');

  const raw2026 = buildDefaultCurriculumMatrix('2026', { includeLegacyTeachers: true });
  const resRaw2026 = generateAutoSchedule(raw2026, classTeachers, '2026', 0);
  const compRaw2026 = auditMatrixCompliance(resRaw2026.grid, raw2026, '2026');
  assert.equal(resRaw2026.clashes.length, 0, '2026 default schedule should have 0 clashes');
  assert.equal(compRaw2026.excessCount, 0, `2026 raw preset must have 0 EXCESS: ${compRaw2026.summaryMessages.join('; ')}`);

  const balanced2026 = buildDefaultCurriculumMatrix('2026', { includeLegacyTeachers: true });
  balanced2026.forEach((r) => {
    if (r.subjectCode.toUpperCase() === 'KLISN') {
      r.periods[1] = 0;
      r.teachers[1] = '';
    }
  });
  const resBal2026 = generateAutoSchedule(balanced2026, classTeachers, '2026', 0);
  const compBal2026 = auditMatrixCompliance(resBal2026.grid, balanced2026, '2026');
  assert.equal(resBal2026.clashes.length, 0);
  assert.equal(resBal2026.unplaced.length, 0, `Balanced 2026 should have 0 unplaced, got ${resBal2026.unplaced.join(', ')}`);
  assert.equal(compBal2026.isCompliant, true, `Balanced 2026 must comply: ${compBal2026.summaryMessages.join('; ')}`);
  console.log('✓ 1.2026: 2026 matrix has 0 excess and achieves 100% compliance when balanced to 50 slots');
}

// 2. Partial Tahun 1 Klinik (only KLIBM=1, KLIMT=1; KLIBC=0, KLISN=0) MUST NOT fabricate KLIBC/KLISN
{
  const matrix = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
  matrix.forEach((r) => {
    const sc = r.subjectCode.toUpperCase();
    if (sc === 'KLIBC' || sc === 'KLISN') {
      r.periods[1] = 0;
      r.teachers[1] = '';
    }
  });
  const { grid, clashes } = generateAutoSchedule(matrix, classTeachers, '2027', 0);
  assert.equal(clashes.length, 0, 'Partial T1 Klinik must have 0 clashes');

  const compBeforeRepair = auditMatrixCompliance(grid, matrix, '2027');
  assert.equal(compBeforeRepair.excessCount, 0, `Partial T1 Klinik EXCESS must be 0: ${compBeforeRepair.summaryMessages.join('; ')}`);
  assert.equal(compBeforeRepair.missingCount, 0, `Partial T1 Klinik MISSING must be 0: ${compBeforeRepair.summaryMessages.join('; ')}`);

  // Ensure Mon-Thu W5 does not contain KLIBC or KLISN
  for (const d of ['ISNIN', 'SELASA', 'RABU', 'KHAMIS'] as const) {
    const c = grid[1]?.[d]?.['W5'];
    if (c) {
      assert.ok(
        !c.subjectCode.includes('KLIBC') && !c.subjectCode.includes('KLISN'),
        `Forbidden fabricated Klinik found at T1 ${d} W5: ${c.subjectCode}`
      );
    }
  }

  // Repair pass with matrixData MUST NOT fabricate missing W5 Klinik cells!
  const rep = repairScheduleViolations(grid, '2027', undefined, matrix);
  const compAfterRepair = auditMatrixCompliance(rep.grid, matrix, '2027');
  assert.equal(compAfterRepair.excessCount, 0, `Post-repair EXCESS must stay 0: ${compAfterRepair.summaryMessages.join('; ')}`);
  assert.equal(compAfterRepair.missingCount, 0, `Post-repair MISSING must stay 0: ${compAfterRepair.summaryMessages.join('; ')}`);
  console.log('✓ 2. Partial Tahun 1 Klinik (2/4): 0 fabricated KLIBC/KLISN in generation or repair');
}

// 3. Zero Tahun 1 Klinik + regular subjects expanded to use freed T1 Mon-Thu W5 capacity
{
  const matrix = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
  matrix.forEach((r) => {
    const sc = r.subjectCode.toUpperCase();
    if (sc.startsWith('KLI')) {
      r.periods[1] = 0;
      r.teachers[1] = '';
    }
    if (sc === 'BM') {
      r.periods[1] = 13; // +4 regular periods reusing the 4 freed Mon-Thu W5 slots (total non-PN=49, PN=1 -> 50)
    }
  });
  const { grid, clashes, unplaced } = generateAutoSchedule(matrix, classTeachers, '2027', 0);
  const comp = auditMatrixCompliance(grid, matrix, '2027');
  assert.equal(clashes.length, 0, 'Zero T1 Klinik + regular W5 overflow must have 0 clashes');
  assert.equal(unplaced.length, 0, `Zero T1 Klinik overflow must fit in freed W5 slots, got unplaced: ${unplaced.join(', ')}`);
  assert.equal(comp.excessCount, 0, `Zero T1 Klinik EXCESS must be 0: ${comp.summaryMessages.join('; ')}`);
  assert.equal(comp.missingCount, 0, `Zero T1 Klinik MISSING must be 0: ${comp.summaryMessages.join('; ')}`);
  console.log('✓ 3. Zero Tahun 1 Klinik (0/4) + expanded regular periods uses freed W5 slots cleanly with 0 fabrications');
}

// 4. PN = 0 must NOT pre-book Perhimpunan in SELASA W1 (and allows expanded regular subjects to reuse SELASA W1)
{
  const matrix = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
  const pnRow = matrix.find((r) => r.subjectCode.toUpperCase() === 'PN')!;
  pnRow.periods[1] = 0;
  pnRow.periods[2] = 0;
  const { grid, clashes } = generateAutoSchedule(matrix, classTeachers, '2027', 0);
  assert.equal(clashes.length, 0);
  for (const g of [1, 2]) {
    for (const d of DAYS_OF_WEEK) {
      Object.values(grid[g]?.[d] || {}).forEach((cell) => {
        if (cell) assert.notEqual(cell.subjectCode.toUpperCase(), 'PN', `Tahun ${g} must have 0 PN periods when PN=0`);
      });
    }
  }
  const comp = auditMatrixCompliance(grid, matrix, '2027');
  assert.equal(comp.isCompliant, true, `PN=0 must stay compliant: ${comp.summaryMessages.join('; ')}`);

  // Also test reallocating freed SELASA W1 to BM (+1 period) in Tahun 1 -> 0 empty slots, 0 unplaced, 100% compliant
  const bmRow = matrix.find((r) => r.subjectCode.toUpperCase() === 'BM')!;
  bmRow.periods[1] += 1;
  const resRealloc = generateAutoSchedule(matrix, classTeachers, '2027', 0);
  const compRealloc = auditMatrixCompliance(resRealloc.grid, matrix, '2027');
  assert.equal(resRealloc.clashes.length, 0);
  assert.equal(resRealloc.unplaced.length, 0);
  assert.equal(compRealloc.isCompliant, true, `PN=0 with BM+1 must comply: ${compRealloc.summaryMessages.join('; ')}`);
  console.log('✓ 4. PN = 0 respected: no forced Perhimpunan placed when periods=0, freed SELASA W1 reusable');
}

// 5. PM-only (PAI = 0) emits strict 'PM', PAI-only (PM = 0) emits strict 'PAI' (never fabricated 'PM/PAI')
{
  const matrix = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
  const pmRow = matrix.find((r) => r.subjectCode.toUpperCase() === 'PM')!;
  const paiRow = matrix.find((r) => r.subjectCode.toUpperCase() === 'PAI')!;
  paiRow.periods[1] = 0;
  paiRow.teachers[1] = '';
  pmRow.periods[2] = 0;
  pmRow.teachers[2] = '';

  const { grid, clashes, unplaced } = generateAutoSchedule(matrix, classTeachers, '2027', 0);
  const comp = auditMatrixCompliance(grid, matrix, '2027');
  const dock = computeUnscheduledLessons(matrix, grid, '2027');
  assert.equal(clashes.length, 0);
  assert.equal(unplaced.length, 0);
  assert.equal(comp.isCompliant, true, `PM-only / PAI-only must comply: ${comp.summaryMessages.join('; ')}`);
  assert.equal(dock.length, 0, 'PM-only / PAI-only must yield 0 Holding Dock cards');

  for (const d of DAYS_OF_WEEK) {
    Object.values(grid[1]?.[d] || {}).forEach((cell) => {
      if (cell) assert.notEqual(cell.subjectCode.toUpperCase(), 'PM/PAI', 'T1 PAI=0 must emit PM, never PM/PAI');
    });
    Object.values(grid[2]?.[d] || {}).forEach((cell) => {
      if (cell) assert.notEqual(cell.subjectCode.toUpperCase(), 'PM/PAI', 'T2 PM=0 must emit PAI, never PM/PAI');
    });
  }
  console.log('✓ 5. PM-only and PAI-only rows emit exact subject codes without PM/PAI fabrication');
}

// 6. Impossible over-capacity Grade 4 (53 non-PN regular periods vs 49 slots):
// Must NEVER fabricate subjects; exact excess stays unplaced + flagged by Holding Dock & auditMatrixCompliance with excessCount === 0
{
  const matrix = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
  const rbt = matrix.find((r) => r.subjectCode.toUpperCase() === 'RBT')!;
  rbt.periods[4] = 6; // exceeds capacity cleanly (+4 extra periods -> total > 50)
  const { grid, unplaced } = generateAutoSchedule(matrix, classTeachers, '2027', 0);
  const comp = auditMatrixCompliance(grid, matrix, '2027');
  const diag = diagnoseScheduleHealth(grid, matrix, '2027');

  assert.equal(comp.excessCount, 0, `Over-capacity must NEVER add extra periods of any subject: ${comp.summaryMessages.join('; ')}`);
  assert.ok(unplaced.length > 0 && comp.missingCount > 0, 'Unplaceable overflow must be explicitly reported as unplaced/missing');
  assert.equal(diag.compliance.isCompliant, false, 'diagnoseScheduleHealth must flag matrix mismatch');
  assert.ok(diag.matrixConflicts.length > 0, 'matrixConflicts banner must list the exact compliance mismatch');
  console.log(`✓ 6. Over-capacity handling: 0 EXCESS periods added, ${unplaced.length} unplaced periods clearly reported`);
}

// 7. smartAutoRepairSchedule preserves exact partial Klinik matrix compliance (0 excess)
{
  const matrix = buildDefaultCurriculumMatrix('2027', { includeLegacyTeachers: true });
  matrix.forEach((r) => {
    if (r.subjectCode.toUpperCase() === 'KLISN') {
      r.periods[1] = 0;
      r.teachers[1] = '';
    }
  });
  const { grid } = generateAutoSchedule(matrix, classTeachers, '2027', 0);
  const rep = smartAutoRepairSchedule({ schedule: grid, matrixData: matrix, classTeachers, academicYear: '2027' });
  const comp = auditMatrixCompliance(rep.grid, matrix, '2027');
  assert.equal(comp.excessCount, 0, `smartAutoRepairSchedule must keep EXCESS=0: ${comp.summaryMessages.join('; ')}`);
  assert.equal(comp.missingCount, 0, `smartAutoRepairSchedule must keep MISSING=0: ${comp.summaryMessages.join('; ')}`);
  console.log('✓ 7. smartAutoRepairSchedule preserves strict Agihan Mata Pelajaran compliance');
}

console.log('\n✅ ALL STRICT AGIHAN MATA PELAJARAN COMPLIANCE TESTS PASSED!');
