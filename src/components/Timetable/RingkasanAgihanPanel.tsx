import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, Printer, TableProperties } from 'lucide-react';
import { SubjectAllocationRow } from './SchoolTimetableMatrix';
import { TeacherDirectoryEntry } from '../../utils/lampiranData';
import {
  buildRingkasanAgihanModel,
  exportRingkasanAgihanToExcel,
  formatPeriodNumber,
} from '../../utils/ringkasanAgihanHelper';
import { triggerSmartPrint } from '../../utils/oprPrintHelper';

interface RingkasanAgihanPanelProps {
  matrixData: SubjectAllocationRow[];
  classTeachers: Record<number, string>;
  teacherList: TeacherDirectoryEntry[];
  academicYear: string;
  schoolName: string;
  schoolCode: string;
}

export const RingkasanAgihanPanel: React.FC<RingkasanAgihanPanelProps> = ({
  matrixData,
  classTeachers,
  teacherList,
  academicYear,
  schoolName,
  schoolCode,
}) => {
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const model = useMemo(
    () => buildRingkasanAgihanModel(matrixData, classTeachers, teacherList),
    [matrixData, classTeachers, teacherList]
  );

  const handleExportExcel = async () => {
    try {
      setExporting(true);
      setNotice(null);
      await exportRingkasanAgihanToExcel({
        model,
        academicYear,
        schoolName,
        schoolCode,
      });
    } catch (err: any) {
      setNotice(`Gagal menjana fail Excel: ${err?.message || 'Ralat tidak diketahui'}`);
    } finally {
      setExporting(false);
    }
  };

  const handlePrint = () => {
    const res = triggerSmartPrint({
      elementId: 'ringkasan-agihan-print-area',
      title: `Ringkasan_Agihan_Waktu_Mengajar_Guru_Sesi_${academicYear}`,
      orientation: 'landscape',
      singlePage: false,
      onNotice: (msg) => setNotice(msg),
    });
    if (res.mode === 'download') {
      setNotice(res.message);
    }
  };

  if (model.columns.length === 0) {
    return null;
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
      {/* Header & Action Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
            <TableProperties className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>Ringkasan Agihan Waktu Mengajar Guru (Sesi {academicYear})</span>
          </h3>
          <p className="text-xs text-slate-400">
            {schoolName} ({schoolCode}) ·{' '}
            <span className="font-mono tabular-nums text-slate-200 font-semibold">
              {model.columns.length} Guru
            </span>{' '}
            · Jumlah Keseluruhan:{' '}
            <span className="font-mono tabular-nums text-white font-bold">
              {formatPeriodNumber(model.totalGrandPeriods)}w
            </span>{' '}
            <span className="font-mono tabular-nums text-slate-400">
              ({formatPeriodNumber(model.totalCorePeriods)} Teras
              {model.totalKlinikPeriods > 0 ? (
                <>
                  {' + '}
                  <span className="text-emerald-400 font-bold">
                    {formatPeriodNumber(model.totalKlinikPeriods)} Klinik
                  </span>
                </>
              ) : null}
              )
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-400 pt-0.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 inline-block" />
              <span>Biru: Guru Kelas / Opsyen</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-400 inline-block" />
              <span>Merah: Tahun 1 (T1)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" />
              <span>Hijau (+n): Klinik / Pemulihan · Dalam kurungan = Guru Pasangan</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-100 border border-slate-700 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Cetak Ringkasan</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold tracking-wide transition shadow-lg shadow-emerald-600/25 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>{exporting ? 'Menjana Excel...' : 'Export Excel Ringkasan (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200">
          {notice}
        </div>
      )}

      {/* Printable Matrix Area (Auto-synced live with Agihan Mengajar) */}
      <div
        id="ringkasan-agihan-print-area"
        className="space-y-5 print:bg-white print:text-slate-900 print:p-2"
      >
        {/* Print-only formal header */}
        <div className="hidden print:block text-center border-b-2 border-slate-800 pb-2 mb-3">
          <div className="text-sm font-black uppercase tracking-wide text-slate-900">
            RINGKASAN AGIHAN WAKTU MENGAJAR GURU — SESI {academicYear}
          </div>
          <div className="text-[11px] font-semibold text-slate-700 mt-0.5">
            {schoolName} ({schoolCode}) · Biru: Guru Kelas · Merah: Tahun 1 · Hijau (+n): Klinik / Pemulihan
          </div>
        </div>

        {model.rows.map((blockCols, blockIdx) => (
          <div
            key={`ringkasan_row_${blockIdx}`}
            className="overflow-x-auto rounded-2xl border border-slate-700/80 print:rounded-none print:border-slate-500 print:overflow-visible"
          >
            <table className="w-full min-w-[780px] print:min-w-0 table-fixed border-collapse text-center">
              <thead>
                {/* Row A: Blue Guru Kelas Badge */}
                <tr className="bg-slate-950/90 print:bg-white">
                  {blockCols.map((col) => (
                    <th
                      key={`gk_${col.teacher.code}`}
                      className={`h-7 px-1.5 py-1 border-b border-r last:border-r-0 border-slate-800 print:border-slate-400 text-[11px] font-black tracking-tight align-middle ${
                        col.classTeacherLabel
                          ? 'text-sky-400 bg-sky-950/35 print:text-blue-700 print:bg-blue-50'
                          : 'text-transparent select-none'
                      }`}
                    >
                      {col.classTeacherLabel || '-'}
                    </th>
                  ))}
                </tr>

                {/* Row B: Teacher Short Label / Code */}
                <tr className="bg-slate-950 print:bg-slate-100 border-b-2 border-slate-700 print:border-slate-800">
                  {blockCols.map((col) => (
                    <th
                      key={`hdr_${col.teacher.code}`}
                      title={`${col.teacher.name} (${col.teacher.code})`}
                      className="px-1.5 py-2 border-r last:border-r-0 border-slate-800 print:border-slate-400 align-middle"
                    >
                      <div className="text-xs font-black text-white print:text-slate-900 tracking-wide">
                        {col.shortLabel}
                      </div>
                      {col.shortLabel !== col.teacher.code && (
                        <div className="text-[10px] font-mono font-semibold text-slate-400 print:text-slate-600 mt-0.5">
                          {col.teacher.code}
                        </div>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                <tr className="bg-slate-900/60 print:bg-white align-top">
                  {blockCols.map((col) => (
                    <td
                      key={`body_${col.teacher.code}`}
                      className="px-1.5 py-2.5 border-r last:border-r-0 border-slate-800 print:border-slate-400 align-top"
                    >
                      <div className="flex flex-col items-center gap-1 min-h-[168px] print:min-h-[135px]">
                        {col.entries.map((entry) => (
                          <div
                            key={entry.id}
                            className={`font-mono tabular-nums text-[11px] leading-snug break-words w-full text-center ${
                              entry.isYear1
                                ? 'text-rose-400 print:text-red-600 font-bold'
                                : entry.isKlinik
                                ? 'text-emerald-300 print:text-emerald-700 font-semibold'
                                : entry.isAssembly
                                ? 'text-slate-500 print:text-slate-500 italic text-[10px] mt-auto pt-1'
                                : 'text-slate-200 print:text-slate-900 font-medium'
                            }`}
                          >
                            {entry.displayText}
                          </div>
                        ))}
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>

              <tfoot>
                <tr className="bg-slate-950 print:bg-slate-100 border-t-2 border-slate-700 print:border-slate-800">
                  {blockCols.map((col) => (
                    <td
                      key={`tot_${col.teacher.code}`}
                      title={`Teras: ${formatPeriodNumber(col.coreTotal)}w${
                        col.klinikTotal > 0 ? ` + Klinik: ${formatPeriodNumber(col.klinikTotal)}w` : ''
                      } = ${formatPeriodNumber(col.grandTotal)}w`}
                      className="py-2 px-1 border-r last:border-r-0 border-slate-800 print:border-slate-400 font-mono tabular-nums text-center"
                    >
                      <span className="text-sm font-black text-white print:text-slate-900">
                        {formatPeriodNumber(col.coreTotal)}
                      </span>
                      {col.klinikTotal > 0 && (
                        <span className="text-sm font-black text-emerald-400 print:text-green-600">
                          +{formatPeriodNumber(col.klinikTotal)}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RingkasanAgihanPanel;
