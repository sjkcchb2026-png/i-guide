import assert from 'node:assert/strict';
import {
  buildVersionDocId,
  computeNextVersionNumber,
  formatDefaultVersionLabel,
  sortTimetableVersions,
  TimetableVersionRecord,
  toChineseVersionNumber,
} from '../src/utils/timetableVersions';
import { createEmptyScheduleGrid } from '../src/components/Timetable/autoScheduler';

// 1. Chinese version number formatting
assert.equal(toChineseVersionNumber(1), '一');
assert.equal(toChineseVersionNumber(2), '二');
assert.equal(toChineseVersionNumber(10), '十');
assert.equal(toChineseVersionNumber(12), '十二');
assert.equal(toChineseVersionNumber(21), '二十一');

assert.equal(formatDefaultVersionLabel(1), 'Versi 1 (第一版本)');
assert.equal(formatDefaultVersionLabel(2), 'Versi 2 (第二版本)');

// 2. Sequential version numbering
const emptyVersions: TimetableVersionRecord[] = [];
assert.equal(computeNextVersionNumber(emptyVersions), 1);

const baseGrid = createEmptyScheduleGrid();
const v2: TimetableVersionRecord = {
  id: 'ver_2027_v2_abc',
  docType: 'SCHEDULE_VERSION',
  schoolCode: 'YCC3404',
  academicYear: '2027',
  versionNumber: 2,
  versionLabel: formatDefaultVersionLabel(2),
  schedule: baseGrid,
  classTeachers: { 1: 'CYN' },
  createdAt: '2026-01-02T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
};
const v1: TimetableVersionRecord = {
  id: 'ver_2027_v1_xyz',
  docType: 'SCHEDULE_VERSION',
  schoolCode: 'YCC3404',
  academicYear: '2027',
  versionNumber: 1,
  versionLabel: formatDefaultVersionLabel(1),
  schedule: baseGrid,
  classTeachers: { 1: 'CYN' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

assert.equal(computeNextVersionNumber([v1, v2]), 3);
const sorted = sortTimetableVersions([v2, v1]);
assert.deepEqual(
  sorted.map((v) => v.versionNumber),
  [1, 2]
);

// 3. Tenant-scoped version doc IDs never collide with schedule_<year> or matrix_<year>
const yccDocId = buildVersionDocId('YCC3404', '2027', 1, 't1');
assert.equal(yccDocId, 'ver_2027_v1_t1');
assert.notEqual(yccDocId, 'schedule_2027');
assert.notEqual(yccDocId, 'matrix_2027');

const otherSchoolDocId = buildVersionDocId('YCC9999', '2027', 2, 't2');
assert.equal(otherSchoolDocId, 'YCC9999__ver_2027_v2_t2');

console.log('ALL TIMETABLE VERSION TESTS PASSED');
