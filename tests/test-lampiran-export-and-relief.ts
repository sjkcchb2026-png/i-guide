import assert from 'node:assert/strict';
import { createEmptyScheduleGrid } from '../src/components/Timetable/autoScheduler';
import { buildDefaultCurriculumMatrix, getDefaultClassTeachers } from '../src/constants/defaultCurriculumMatrix';
import { OFFICIAL_TEACHERS } from '../src/constants/officialRoster';
import {
  OPTION_A_COLUMNS,
  buildClassLampiranAAnalysis,
  buildTeacherOptionAMatrix,
} from '../src/utils/lampiranData';
import { buildAllTimetablesWorkbook } from '../src/utils/timetableExport';
import {
  dateStrToDayOfWeek,
  detectAbsentTeachersForDate,
  generateAutoReliefPlan,
} from '../src/utils/autoReliefEngine';

async function runTests() {
  const teacherMapping = {
    list: OFFICIAL_TEACHERS.map((t) => ({
      id: t.id,
      num: t.num,
      code: t.code,
      name: t.name,
    })),
  };

  const grid = createEmptyScheduleGrid();
  const academicYear = '2027';

  // Populate representative schedule cells under the Unified Bell System (07:00-07:15 Pagi 0w, W1-W5 07:15-09:45, Rehat 09:45-10:15, W6-W11 10:15-13:15)
  grid[1].ISNIN.MEMBACA = {
    subjectId: 'membaca',
    subjectCode: 'MEMBACA',
    subjectName: 'PROGRAM MEMBACA',
    teacherCode: 'LRR',
    periodLength: 0,
  };
  grid[1].ISNIN.W1 = {
    subjectId: 'bc',
    subjectCode: 'BC',
    subjectName: 'BAHASA CINA',
    teacherCode: 'LRR',
    periodLength: 1,
  };
  grid[1].ISNIN.W2 = {
    subjectId: 'bm',
    subjectCode: 'BM',
    subjectName: 'BAHASA MELAYU',
    teacherCode: 'KL',
    periodLength: 1,
  };
  grid[1].ISNIN.W3 = {
    subjectId: 'bi',
    subjectCode: 'BI',
    subjectName: 'BAHASA INGGERIS',
    teacherCode: 'DT',
    periodLength: 1,
  };
  grid[1].ISNIN.W4 = {
    subjectId: 'am',
    subjectCode: 'AM',
    subjectName: 'ALAM DAN MANUSIA',
    teacherCode: 'NCY/VY',
    isCoTeaching: true,
    periodLength: 1,
  };
  // Tahun 1 W5 (09:15-09:45) locked Klinik + PKAR combined 1.0w slot
  grid[1].ISNIN.W5 = {
    subjectId: 'klibm_pkar',
    subjectCode: 'KLIBM+PKAR',
    subjectName: 'KLINIK BM + PKAR',
    klinikSubjectCode: 'KLIBM',
    teacherCode: 'NCY',
    isAutoPKAR: true,
    isLocked: true,
    periodLength: 1,
  };
  grid[1].ISNIN.W6 = {
    subjectId: 'bc',
    subjectCode: 'BC',
    subjectName: 'BAHASA CINA',
    teacherCode: 'LRR',
    periodLength: 1,
  };

  // SELASA W1 (PN) & W5 (Klinik + PKAR)
  grid[1].SELASA.W1 = {
    subjectId: 'pn',
    subjectCode: 'PN',
    subjectName: 'PERHIMPUNAN RASMI',
    teacherCode: 'SEMUA',
    periodLength: 1,
  };
  grid[1].SELASA.W5 = {
    subjectId: 'klibi_pkar',
    subjectCode: 'KLIBI+PKAR',
    subjectName: 'KLINIK BI + PKAR',
    klinikSubjectCode: 'KLIBI',
    teacherCode: 'MFA',
    isAutoPKAR: true,
    isLocked: true,
    periodLength: 1,
  };
  grid[1].SELASA.MEMBACA = {
    subjectId: 'membaca',
    subjectCode: 'MEMBACA',
    subjectName: 'PROGRAM MEMBACA',
    teacherCode: 'LRR',
    periodLength: 0,
  };

  // Tahun 2 ISNIN & RABU/KHAMIS TASMIK (14:00-15:00)
  grid[2].ISNIN.W1 = {
    subjectId: 'bm',
    subjectCode: 'BM',
    subjectName: 'BAHASA MELAYU',
    teacherCode: 'LMI',
    periodLength: 1,
  };
  grid[2].ISNIN.W5 = {
    subjectId: 'mt',
    subjectCode: 'MT',
    subjectName: 'MATEMATIK',
    teacherCode: 'JW',
    periodLength: 1,
  };
  grid[2].ISNIN.W11 = {
    subjectId: 'klibm',
    subjectCode: 'KLIBM',
    subjectName: 'KLINIK BM',
    teacherCode: 'VY',
    periodLength: 1,
  };
  grid[2].RABU.TASMIK = {
    subjectId: 'tasmik',
    subjectCode: 'TASMIK',
    subjectName: 'PROGRAM TASMIK',
    teacherCode: 'MFA',
    periodLength: 1,
    customTime: '14:00-15:00',
    isManualSlot: true,
  };
  // Heavy workload on HHH (4 periods on ISNIN) vs light workload on LSC (0 periods on ISNIN)
  grid[3].ISNIN.W2 = { subjectId: 'mt', subjectCode: 'MT', subjectName: 'MATEMATIK', teacherCode: 'HHH', periodLength: 1 };
  grid[3].ISNIN.W3 = { subjectId: 'mt', subjectCode: 'MT', subjectName: 'MATEMATIK', teacherCode: 'HHH', periodLength: 1 };
  grid[3].ISNIN.W6 = { subjectId: 'mt', subjectCode: 'MT', subjectName: 'MATEMATIK', teacherCode: 'HHH', periodLength: 1 };
  grid[3].ISNIN.W7 = { subjectId: 'mt', subjectCode: 'MT', subjectName: 'MATEMATIK', teacherCode: 'HHH', periodLength: 1 };

  // ============================================================================
  // TEST 1: Option A Teacher Matrix (Lampiran B)
  // ============================================================================
  assert.equal(OPTION_A_COLUMNS.length, 13, 'Option A must have exact 13 columns');
  assert.equal(OPTION_A_COLUMNS[5].isPKARColumn, true, 'W5 column must carry T1 Klinik+PKAR flag');
  assert.equal(OPTION_A_COLUMNS[0].isMorningFixed, true, 'Col 0 must be morning 07:00-07:15 0w duty');

  const lrrBundle = buildTeacherOptionAMatrix(grid, 'LRR', academicYear);
  assert.equal(lrrBundle.grid.ISNIN.MEMBACA?.isMorningDuty, true, 'LRR MEMBACA must render in Col 0 as 0w duty');
  assert.equal(lrrBundle.grid.ISNIN.W1?.subjectCode, 'BC');
  assert.equal(lrrBundle.grid.ISNIN.W1?.grade, 1);
  assert.equal(lrrBundle.grid.ISNIN.W6?.subjectCode, 'BC');
  assert.equal(lrrBundle.grid.ISNIN.W6?.grade, 1);
  assert.equal(lrrBundle.grid.SELASA.W1?.subjectCode, 'PN', 'SELASA W1 must remain PN');
  assert.equal(lrrBundle.daily.ISNIN, 2.0, 'LRR ISNIN regular load = W1(1.0) + W6(1.0) = 2.0 (MEMBACA = 0w)');

  // NCY teaches T1 W4 (1.0w) + T1 W5 KLIBM+PKAR (1.0w) = 2.0w on ISNIN
  const ncyBundle = buildTeacherOptionAMatrix(grid, 'NCY', academicYear);
  assert.equal(ncyBundle.grid.ISNIN.W4?.subjectCode, 'AM');
  assert.equal(ncyBundle.grid.ISNIN.W5?.isPKAR, true, 'Col W5 must reflect Tahun 1 Klinik+PKAR');
  assert.equal(ncyBundle.grid.ISNIN.W5?.periodLength, 1);
  assert.equal(ncyBundle.daily.ISNIN, 2.0);

  // MFA has T1 SELASA W5 Klinik+PKAR (1w = 30m) and RABU TASMIK 14:00-15:00 (2w = 60m, even if saved with legacy periodLength: 1)
  const mfaBundle = buildTeacherOptionAMatrix(grid, 'MFA', academicYear);
  assert.equal(mfaBundle.grid.SELASA.W5?.isPKAR, true);
  assert.equal(mfaBundle.tasmikSessions.length, 1, 'MFA must have 1 Mon-Thu 14:00-15:00 Tasmik session recorded');
  assert.equal(mfaBundle.tasmikSessions[0].time, '14:00-15:00');
  assert.equal(mfaBundle.tasmikSessions[0].periodLength, 2, '14:00-15:00 TASMIK must resolve to 2 waktu (60 minit)');
  assert.equal(mfaBundle.daily.RABU, 2.0, 'RABU 14:00-15:00 TASMIK must count as 2.0 waktu (60 minit)');
  assert.equal(mfaBundle.totalMinit, 120, 'MFA totalMinit must equal SELASA W1 PN (30m) + SELASA W5 (30m) + RABU TASMIK (60m) = 120m');

  // Verify legacy TASMIK without customTime defaults to 60m (2w), while explicit 14:00-14:30 stays 30m (1w)
  const tasmikEdgeGrid = createEmptyScheduleGrid();
  tasmikEdgeGrid[2].ISNIN.TASMIK = {
    subjectId: 'tasmik',
    subjectCode: 'TASMIK',
    subjectName: 'PROGRAM TASMIK',
    teacherCode: 'MFA',
    periodLength: 1,
    isManualSlot: true,
  };
  tasmikEdgeGrid[2].SELASA.TASMIK = {
    subjectId: 'tasmik',
    subjectCode: 'TASMIK',
    subjectName: 'PROGRAM TASMIK',
    teacherCode: 'MFA',
    periodLength: 1,
    customTime: '14:00-14:30',
    isManualSlot: true,
  };
  const edgeMfa = buildTeacherOptionAMatrix(tasmikEdgeGrid, 'MFA', academicYear);
  assert.equal(edgeMfa.daily.ISNIN, 2.0, 'Legacy TASMIK without customTime must resolve to 2.0 waktu (60 minit)');
  assert.equal(edgeMfa.daily.SELASA, 2.0, 'SELASA = W1 PN (1.0w) + explicit 14:00-14:30 TASMIK (1.0w) = 2.0w');
  assert.equal(edgeMfa.totalMinit, 120, 'PN (30m) + legacy 60m TASMIK + explicit 30m TASMIK must total 120 minit');

  assert.equal(
    lrrBundle.totalMinit,
    lrrBundle.analysisRows.reduce((acc, r) => acc + r.minit, 0),
    'Lampiran B totalMinit must equal sum of rows'
  );

  // ============================================================================
  // TEST 2: Lampiran A Class Analysis
  // ============================================================================
  const matrixData = buildDefaultCurriculumMatrix(academicYear, { includeLegacyTeachers: true });
  const classTeachers = getDefaultClassTeachers(true);
  const class1Analysis = buildClassLampiranAAnalysis(
    grid,
    1,
    academicYear,
    matrixData,
    teacherMapping,
    'CODE'
  );
  const pkarClassRows = class1Analysis.analysisRows.filter((r) => r.mp.includes('PKAR'));
  assert.ok(pkarClassRows.length > 0, 'Class 1 Lampiran A must include Tahun 1 W5 Klinik+PKAR row');
  assert.equal(
    class1Analysis.totalMinit,
    class1Analysis.analysisRows.reduce((acc, r) => acc + r.minit, 0)
  );

  const class2Analysis = buildClassLampiranAAnalysis(
    grid,
    2,
    academicYear,
    matrixData,
    teacherMapping,
    'CODE'
  );
  const tasmikClass2Row = class2Analysis.analysisRows.find((r) => r.mp.includes('TASMIK'));
  assert.ok(tasmikClass2Row, 'Class 2 Lampiran A must include TASMIK row');
  assert.equal(tasmikClass2Row.bilWaktu, 2, 'Class 2 RABU TASMIK 14:00-15:00 must show 2 waktu');
  assert.equal(tasmikClass2Row.minit, 60, 'Class 2 RABU TASMIK 14:00-15:00 must show 60 minit');

  // ============================================================================
  // TEST 3: Styled Bulk Excel Workbook (Jadual Induk + 6 Lampiran A + 14 Lampiran B)
  // ============================================================================
  const wb = await buildAllTimetablesWorkbook({
    schedule: grid,
    academicYear,
    schoolName: 'SJK (C) Chung Hua Balingian',
    schoolCode: 'YCC3404',
    classTeachers,
    matrixData,
    teacherMapping,
    displayMode: 'CODE',
    kemaskiniDate: '14.11.2026',
  });

  assert.equal(wb.worksheets.length, 1 + 6 + OFFICIAL_TEACHERS.length, 'Workbook must contain Jadual Induk + 6 Class + 14 Teacher sheets');
  wb.worksheets.forEach((ws) => {
    assert.ok(ws.name.length <= 31, `Worksheet name "${ws.name}" exceeds 31 chars`);
  });

  const ncySheet = wb.getWorksheet('Lampiran B - NCY');
  assert.ok(ncySheet, 'Lampiran B - NCY sheet must exist');
  const hdrW1Fill: any = ncySheet.getCell(6, 3).fill; // Col 3 = W1
  assert.equal(hdrW1Fill?.fgColor?.argb, 'FFCCFFCC', 'Header W1 cell must use #CCFFCC background');
  // Col 8 (index 6 in OPTION_A_COLUMNS -> Excel Col 8) is REHAT (#B8CCE4)
  assert.equal(ncySheet.getCell(7, 8).value, 'R', 'ISNIN REHAT cell must spell R');
  assert.equal(ncySheet.getCell(8, 8).value, 'E', 'SELASA REHAT cell must spell E');
  assert.equal(ncySheet.getCell(11, 8).value, 'T', 'JUMAAT REHAT cell must spell T');
  const rehatFill: any = ncySheet.getCell(7, 8).fill;
  assert.equal(rehatFill?.fgColor?.argb, 'FFB8CCE4', 'REHAT column must use #B8CCE4');
  // NCY ISNIN W5 (Excel Col 7) -> PKAR green #DCFCE7
  const pkarFill: any = ncySheet.getCell(7, 7).fill;
  assert.equal(pkarFill?.fgColor?.argb, 'FFDCFCE7', 'T1 W5 Klinik+PKAR cell must use #DCFCE7');

  const xlsxBuffer = await wb.xlsx.writeBuffer();
  assert.ok((xlsxBuffer as ArrayBuffer).byteLength > 5000, 'Generated Excel buffer must be non-trivial');

  // ============================================================================
  // TEST 4: Auto-Relief Sync with Kehadiran Staf + Zero Clock-Overlap + Lightest Load
  // ============================================================================
  assert.equal(dateStrToDayOfWeek('2026-11-16'), 'ISNIN');
  assert.equal(dateStrToDayOfWeek('2026-11-15'), null);

  const detectedAbsent = detectAbsentTeachersForDate({
    dateStr: '2026-11-16',
    teacherMapping,
    staffDirectory: OFFICIAL_TEACHERS.map((o) => ({ id: o.id, name: o.name, email: o.email, code: o.code })),
    absenceRecords: [
      {
        id: 'abs1',
        userId: 'staff_000717131252', // LRR
        userName: 'LAM RONG RONG',
        userEmail: 'g-52567531@moe-dl.edu.my',
        date: '2026-11-16',
        category: 'CUTI_SAKIT',
        reason: 'MC Klinik',
      },
      {
        id: 'abs2',
        userEmail: 'g-94251439@moe-dl.edu.my', // NCY
        date: '2026-11-16',
        category: 'KURSUS',
        reason: 'Bengkel Sains',
      },
    ],
  });

  assert.equal(detectedAbsent.length, 2, 'Should detect LRR and NCY from Kehadiran Staf');

  const reliefPlan = generateAutoReliefPlan({
    schedule: grid,
    academicYear,
    dateStr: '2026-11-16',
    absentTeacherCodes: detectedAbsent.map((d) => d.teacherCode),
    teacherMapping,
    detectedAbsentTeachers: detectedAbsent,
  });

  const t1W1Slot = reliefPlan.slots.find((s) => s.slotKey === 'T1_ISNIN_W1');
  assert.ok(t1W1Slot, 'Must flag Tahun 1 W1');
  // Under Unified Bell, LRR T1 W1 is 07:15-07:45 and LMI T2 W1 is 07:15-07:45 -> must exclude LMI!
  assert.equal(
    t1W1Slot?.recommendedCandidates.some((c) => c.code === 'LMI'),
    false,
    'LMI (T2 W1 07:15-07:45) overlaps T1 W1 (07:15-07:45) and must be excluded'
  );

  const w5Slot = reliefPlan.slots.find((s) => s.slotKey === 'T1_ISNIN_W5');
  assert.ok(w5Slot, 'Must flag Tahun 1 W5 (Klinik + PKAR)');
  assert.equal(
    w5Slot?.recommendedCandidates.some((c) => c.code === 'JW'),
    false,
    'JW (T2 W5 09:15-09:45) overlaps T1 W5 (09:15-09:45) and must be excluded'
  );
  assert.notEqual(
    w5Slot?.assignedSubstituteCode,
    'HHH',
    'Lighter daily workload teacher must be prioritized over HHH (4w)'
  );

  console.log('✅ All Lampiran A/B Option A, Fixed Tasmik 14:00-15:00, Bulk Excel Export, and Auto-Relief tests passed!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
