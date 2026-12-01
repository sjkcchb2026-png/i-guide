import React, { useMemo, useState } from 'react';
import {
  DayOfWeek,
  DAYS_OF_WEEK,
  ScheduleGrid,
  getGradeDaySlots,
} from './types';
import {
  OPTION_A_COLUMNS,
  TeacherDirectoryEntry,
  doesCellMatchTeacherEntry,
  resolveCellPemulihanTeacher,
} from '../../utils/lampiranData';
import { PrasekolahTimetableDoc } from '../../utils/prasekolahTimetable';
import { Clock, CheckCircle2, Users, BookOpen, Calendar, Search } from 'lucide-react';

interface SemakGuruKosongViewProps {
  schedule: ScheduleGrid;
  academicYear: string;
  teacherMapping: { list: TeacherDirectoryEntry[] };
  guruPemulihanCode?: string;
  prasekolahDoc?: PrasekolahTimetableDoc | null;
}

function parseClockMinutes(clockRange: string): { start: number; end: number } {
  const [sStr, eStr] = clockRange.split('-').map((s) => s.trim());
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  return { start: toMin(sStr || '07:15'), end: toMin(eStr || '07:45') };
}

export const SemakGuruKosongView: React.FC<SemakGuruKosongViewProps> = ({
  schedule,
  academicYear,
  teacherMapping,
  guruPemulihanCode,
  prasekolahDoc,
}) => {
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>('ISNIN');
  const periodOptions = useMemo(
    () => OPTION_A_COLUMNS.filter((c) => !c.isRecess),
    []
  );
  const [selectedSlotId, setSelectedSlotId] = useState<string>(periodOptions[0]?.slotId || 'W1');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const selectedColumn = useMemo(
    () => periodOptions.find((c) => c.slotId === selectedSlotId) || periodOptions[0],
    [periodOptions, selectedSlotId]
  );

  const periodStatus = useMemo(() => {
    const { start, end } = parseClockMinutes(selectedColumn?.t2To6Time || '07:15-07:45');
    const freeTeachers: Array<{ teacher: TeacherDirectoryEntry; dailyLoad: number }> = [];
    const busyTeachers: Array<{
      teacher: TeacherDirectoryEntry;
      classes: string[];
      dailyLoad: number;
    }> = [];

    const q = searchTerm.trim().toUpperCase();

    teacherMapping.list.forEach((teacher) => {
      if (q) {
        const matchSearch =
          teacher.name.toUpperCase().includes(q) ||
          teacher.code.toUpperCase().includes(q) ||
          String(teacher.position || '').toUpperCase().includes(q);
        if (!matchSearch) return;
      }

      const teachingHere: string[] = [];
      let dailyLoad = 0;

      // Tuesday W1 Perhimpunan Rasmi
      if (selectedDay === 'SELASA' && selectedColumn.slotId === 'W1') {
        teachingHere.push('Perhimpunan Rasmi (PN)');
      }

      // Check mainstream grades 1..6 for overlap with [start, end) + tally daily load
      [1, 2, 3, 4, 5, 6].forEach((grade) => {
        const daySlots = getGradeDaySlots(grade, selectedDay, academicYear);
        daySlots.forEach((gs) => {
          if (gs.isRecess) return;
          const cell = schedule[grade]?.[selectedDay]?.[gs.slotId];
          if (!cell || !cell.subjectCode) return;

          const mainstreamMatch = doesCellMatchTeacherEntry(cell, teacher.code, teacher);
          const pemTeacher = resolveCellPemulihanTeacher(cell, guruPemulihanCode);
          const pemMatch = Boolean(
            cell.isPemulihan && pemTeacher === teacher.code.toUpperCase() && !mainstreamMatch
          );
          if (!mainstreamMatch && !pemMatch) return;

          if (cell.subjectCode.toUpperCase() !== 'PN') {
            dailyLoad += cell.periodLength ?? (gs.slotId === 'PKAR' || gs.slotId === 'MEMBACA' ? 0.5 : 1);
          }

          const overlaps = Math.max(gs.startMinutes, start) < Math.min(gs.endMinutes, end);
          if (overlaps) {
            const label = pemMatch
              ? `Tahun ${grade} · ${cell.subjectCode === 'MT' ? 'PMT' : 'PBM'}`
              : `Tahun ${grade} · ${cell.subjectCode}`;
            if (!teachingHere.includes(label)) {
              teachingHere.push(label);
            }
          }
        });
      });

      // Check Prasekolah timetable blocks
      if (prasekolahDoc?.blocks?.[selectedDay]) {
        prasekolahDoc.blocks[selectedDay].forEach((blk) => {
          if (blk.isRecess) return;
          const blkTeacherRaw = (blk.teacherCode || prasekolahDoc.guruPrasekolahCode || '').trim().toUpperCase();
          const tokens = blkTeacherRaw.split(/[/,&+]/).map((s) => s.trim()).filter(Boolean);
          if (!tokens.includes(teacher.code.toUpperCase())) return;
          dailyLoad += blk.periodEquivalent ?? 1;
          const overlaps = Math.max(blk.startMinutes, start) < Math.min(blk.endMinutes, end);
          if (overlaps) {
            teachingHere.push(`Prasekolah · ${blk.activityName || blk.learningArea}`);
          }
        });
      }

      const roundedLoad = Math.round(dailyLoad * 10) / 10;
      if (teachingHere.length > 0) {
        busyTeachers.push({ teacher, classes: teachingHere, dailyLoad: roundedLoad });
      } else {
        freeTeachers.push({ teacher, dailyLoad: roundedLoad });
      }
    });

    freeTeachers.sort((a, b) => a.dailyLoad - b.dailyLoad || a.teacher.name.localeCompare(b.teacher.name));
    busyTeachers.sort((a, b) => a.teacher.name.localeCompare(b.teacher.name));

    return { freeTeachers, busyTeachers };
  }, [schedule, selectedDay, selectedColumn, academicYear, teacherMapping.list, guruPemulihanCode, prasekolahDoc, searchTerm]);

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Semak Guru Kosong
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-white mt-1">
              Semakan Guru Waktu Lapang &amp; Jadual Mengajar Semasa
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pilih hari dan waktu untuk mengenal pasti guru yang lapang bagi tujuan ganti kelas, pemantauan atau mesyuarat ringkas.
            </p>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari nama / kod guru..."
              className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white placeholder-slate-500 outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Day & Period Selectors */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-800/80">
          <div className="space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-blue-400" />
              <span>Pilih Hari:</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DAYS_OF_WEEK.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDay(d)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                    selectedDay === d
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Pilih Waktu / Masa:</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {periodOptions.map((col) => (
                <button
                  key={col.slotId}
                  type="button"
                  onClick={() => setSelectedSlotId(col.slotId)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                    selectedSlotId === col.slotId
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  <div>{col.slotId}</div>
                  <div className="text-[9px] opacity-80 font-mono">{col.t2To6Time}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Results Split Grid: Free vs Busy */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Free Teachers */}
        <div className="bg-slate-900 border border-emerald-700/40 rounded-3xl p-5 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-emerald-300">
                  Guru Kosong / Waktu Lapang ({periodStatus.freeTeachers.length})
                </h3>
                <p className="text-[11px] text-slate-400">
                  {selectedDay} · {selectedColumn?.slotId} ({selectedColumn?.displayTime})
                </p>
              </div>
            </div>
          </div>

          {periodStatus.freeTeachers.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">
              Tiada guru kosong pada slot ini.
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {periodStatus.freeTeachers.map(({ teacher, dailyLoad }) => (
                <div
                  key={teacher.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-emerald-950/25 border border-emerald-700/30"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-600/30 text-emerald-200 font-mono text-[10px] font-black">
                        {teacher.code}
                      </span>
                      <span className="text-xs font-black text-white truncate">
                        {teacher.name}
                      </span>
                    </div>
                    {(teacher.position || teacher.role) && (
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {teacher.position || teacher.role}
                      </div>
                    )}
                  </div>
                  <span className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[10px] font-mono font-bold text-slate-300">
                    Beban Hari: {dailyLoad}w
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Busy Teachers */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-blue-400" />
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-blue-300">
                  Guru Sedang Mengajar ({periodStatus.busyTeachers.length})
                </h3>
                <p className="text-[11px] text-slate-400">
                  {selectedDay} · {selectedColumn?.slotId} ({selectedColumn?.displayTime})
                </p>
              </div>
            </div>
            <Users className="w-4 h-4 text-slate-500" />
          </div>

          {periodStatus.busyTeachers.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">
              Tiada guru dijadualkan mengajar pada slot ini.
            </div>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {periodStatus.busyTeachers.map(({ teacher, classes, dailyLoad }) => (
                <div
                  key={teacher.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-950/70 border border-slate-800"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-blue-600/30 text-blue-200 font-mono text-[10px] font-black">
                        {teacher.code}
                      </span>
                      <span className="text-xs font-black text-white truncate">
                        {teacher.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {classes.map((cls, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-md bg-blue-950/80 border border-blue-700/50 text-[10px] font-bold text-blue-200"
                        >
                          {cls}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[10px] font-mono font-bold text-slate-400">
                    {dailyLoad}w
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
