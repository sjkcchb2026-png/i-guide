import React, { useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  X,
  CheckCircle2,
  AlertTriangle,
  Database,
  Download,
  Printer,
  RotateCcw,
  Sparkles,
  Languages,
  Clock,
  Info,
} from 'lucide-react';
import { DAYS_OF_WEEK } from './types';
import { PrasekolahTimetableDoc } from '../../utils/prasekolahTimetable';
import {
  DAY_LABELS_ZH,
  InstructionLanguage,
  PrasekolahDisplayMode,
  PrasekolahMatrixData,
  STANDARD_DAILY_TOTAL_MINUTES,
  STANDARD_LANG_TOTAL_MINUTES,
  STANDARD_WEEKLY_TOTAL_MINUTES,
  buildPrasekolahWeeklySummary,
  convertMatrixToPrasekolahDoc,
  exportPrasekolahStandardExcel,
  formatCellLabel,
  getMergedDaySegments,
  parsePrasekolahMatrixFile,
} from '../../utils/prasekolahImporter';

interface PrasekolahImportConverterProps {
  baseDoc: PrasekolahTimetableDoc;
  isAdmin: boolean;
  isSaving?: boolean;
  initialMatrix?: PrasekolahMatrixData | null;
  piTeacher?: { code: string; name: string } | null;
  onSaveConvertedDoc: (nextDoc: PrasekolahTimetableDoc) => Promise<void> | void;
  onClose: () => void;
}

const DISPLAY_MODES: Array<{ key: PrasekolahDisplayMode; label: string; sub: string }> = [
  { key: 'CODE', label: '代码', sub: 'Kod' },
  { key: 'BM', label: '国语全称', sub: 'BM' },
  { key: 'BILINGUAL', label: '双语', sub: 'Dwibahasa' },
];

function getScreenCellClasses(lang: InstructionLanguage): string {
  if (lang === 'BM') {
    return 'bg-lime-200/95 text-slate-900 border-lime-500/70';
  }
  if (lang === 'BI') {
    return 'bg-amber-200/95 text-slate-900 border-amber-500/70';
  }
  if (lang === 'BC') {
    return 'bg-pink-200/95 text-slate-900 border-pink-400/80';
  }
  return 'bg-white text-slate-900 border-slate-300';
}

function getPrintCellClasses(lang: InstructionLanguage): string {
  if (lang === 'BM') return 'bg-[#d9f99d] text-black';
  if (lang === 'BI') return 'bg-[#fef08a] text-black';
  if (lang === 'BC') return 'bg-[#fbcfe8] text-black';
  return 'bg-white text-black';
}

function getLangBadgeText(lang: InstructionLanguage): string {
  if (lang === 'BM') return 'BM';
  if (lang === 'BI') return 'BI';
  if (lang === 'BC') return 'BC';
  return '共享';
}

export const PrasekolahImportConverter: React.FC<PrasekolahImportConverterProps> = ({
  baseDoc,
  isAdmin,
  isSaving = false,
  initialMatrix = null,
  piTeacher = null,
  onSaveConvertedDoc,
  onClose,
}) => {
  const [matrix, setMatrix] = useState<PrasekolahMatrixData | null>(initialMatrix);
  const [displayMode, setDisplayMode] = useState<PrasekolahDisplayMode>('BILINGUAL');
  const [isParsing, setIsParsing] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isSavingLocal, setIsSavingLocal] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  React.useEffect(() => {
    if (initialMatrix) {
      setMatrix(initialMatrix);
      setFeedback({
        type: 'success',
        text: `已自动识别并转换工作表「${initialMatrix.sheetName}」：展开合并单元格 ${initialMatrix.mergedCellsFilledCount} 处，过滤非正式时段 ${initialMatrix.filteredOutCount} 行。`,
      });
    }
  }, [initialMatrix]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const summary = useMemo(() => {
    if (!matrix) return null;
    return buildPrasekolahWeeklySummary(matrix);
  }, [matrix]);

  const handleSelectedFile = async (file: File | null | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
      setFeedback({
        type: 'error',
        text: '请上传 .xlsx、.xls 或 .csv 格式的 Prasekolah 时间表文件。',
      });
      return;
    }

    setIsParsing(true);
    setFeedback(null);
    try {
      const parsed = await parsePrasekolahMatrixFile(file);
      setMatrix(parsed);
      setFeedback({
        type: 'success',
        text: `已成功解析工作表「${parsed.sheetName}」：自动填充合并单元格 ${parsed.mergedCellsFilledCount} 处，已过滤非正式时段（如 Minum Pagi）${parsed.filteredOutCount} 行。`,
      });
    } catch (err) {
      console.error('Prasekolah matrix parse error:', err);
      const msg = err instanceof Error ? err.message : '解析文件失败，请检查文件格式。';
      setFeedback({
        type: 'error',
        text: msg,
      });
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    handleSelectedFile(file);
  };

  const handleSaveToDb = async () => {
    if (!matrix || !isAdmin) return;
    setIsSavingLocal(true);
    setFeedback(null);
    try {
      const nextDoc = convertMatrixToPrasekolahDoc(matrix, baseDoc, piTeacher);
      await onSaveConvertedDoc(nextDoc);
      const piMins = summary?.byCode['PI/PM'] || 0;
      const piNote =
        piTeacher && piMins > 0
          ? `（其中 PI/PM 共 ${piMins} 分钟的 PI 节数已自动同步至宗教师 ${piTeacher.name} [${piTeacher.code}] 的个人时间表）`
          : '';
      setFeedback({
        type: 'success',
        text: `已将转换后的标准 Prasekolah 时间表保存至系统数据库（prasekolah_timetables）${piNote}。`,
      });
    } catch (err) {
      console.error('Failed to save converted Prasekolah doc:', err);
      const msg = err instanceof Error ? err.message : '保存失败，请稍后重试。';
      setFeedback({
        type: 'error',
        text: `保存至数据库失败：${msg}`,
      });
    } finally {
      setIsSavingLocal(false);
    }
  };

  const handleExportExcel = async () => {
    if (!matrix || !summary) return;
    setIsExportingExcel(true);
    try {
      await exportPrasekolahStandardExcel(matrix, summary, {
        displayMode,
        className: baseDoc.className,
        academicYear: matrix.academicYear || baseDoc.academicYear,
        guruName: matrix.guruName || baseDoc.guruPrasekolahName,
        ppmName: matrix.ppmName || baseDoc.ppmName,
      });
      setFeedback({
        type: 'info',
        text: '已生成并下载系统标准版 Excel（含「万年烟中华公学 SJK(C) Chung Hua Balingian」抬头及楷体排版）。',
      });
    } catch (err) {
      console.error('Failed to export Prasekolah Excel:', err);
      setFeedback({
        type: 'error',
        text: '导出 Excel 失败，请重试。',
      });
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportPdfPrint = () => {
    if (!matrix || !summary) return;
    document.body.classList.add('pra-matrix-printing');
    const cleanup = () => {
      document.body.classList.remove('pra-matrix-printing');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    // Give the browser a tick to apply print styles before opening print preview
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1500);
    }, 80);
  };

  const guruDisplay = matrix?.guruName || baseDoc.guruPrasekolahName || '-';
  const ppmDisplay = matrix?.ppmName || baseDoc.ppmName || '-';
  const yearDisplay = matrix?.academicYear || baseDoc.academicYear || '2027';
  const busySaving = isSaving || isSavingLocal;

  return (
    <div className="bg-slate-900/95 border border-cyan-500/40 rounded-2xl p-5 shadow-2xl space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              导入并转换 Prasekolah 时间表
            </span>
            <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 text-[10px] font-bold">
              支持工作表 2027 PRAINS · 横向 3 列/天 · 自动展开合并单元格
            </span>
          </div>
          <h4 className="text-base font-black text-white tracking-tight">
            上传原始 Excel / CSV → 三语标准化映射 → 星期 × 时间段矩阵预览与导出
          </h4>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="self-start md:self-center px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span>收起</span>
        </button>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-5 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          isDragOver
            ? 'border-cyan-400 bg-cyan-500/10'
            : 'border-slate-700 bg-slate-950/70 hover:border-cyan-500/50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => handleSelectedFile(e.target.files?.[0])}
          className="hidden"
        />

        <div className="space-y-1.5">
          <div className="text-sm font-bold text-white flex items-center gap-2">
            <Upload className="w-4 h-4 text-cyan-400" />
            <span>
              {matrix
                ? `当前已加载：${matrix.fileName}（工作表：${matrix.sheetName}）`
                : '拖放或选择包含「2027 PRAINS」的 Excel / CSV 文件'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            自动识别 A–C (ISNIN)、D–F (SELASA)、G–I (RABU)、J–L (KHAMIS)、M–O (JUMAAT) 结构，
            读取合并单元格（<code className="text-cyan-300">!merges</code>）补全连堂课（如 BM Asas、BI BASIC、BC、AP、PI/PM、MA、LA），
            自动过滤 <code className="text-amber-300">Minum Pagi</code> 并仅保留 <code className="text-emerald-300">07:30–11:30</code> 正式课时（每日 240 分钟）。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isParsing}
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-cyan-600/20 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{isParsing ? '正在解析...' : matrix ? '重新上传文件' : '选择 Excel / CSV'}</span>
          </button>
          {matrix && (
            <button
              type="button"
              onClick={() => {
                setMatrix(null);
                setFeedback(null);
              }}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>清除</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-start justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
              : feedback.type === 'error'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              : 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] underline opacity-80 hover:opacity-100 shrink-0 cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {/* Matrix Preview & Weekly Summary */}
      {matrix && summary && (
        <div className="space-y-5">
          {/* Toolbar: Display Mode Switch + Action Buttons */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-slate-950/80 border border-slate-800 rounded-xl p-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
                <Languages className="w-4 h-4 text-cyan-400" />
                <span>显示模式：</span>
              </div>
              <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-0.5">
                {DISPLAY_MODES.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setDisplayMode(m.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      displayMode === m.key
                        ? 'bg-cyan-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {m.label} <span className="text-[10px] opacity-80">({m.sub})</span>
                  </button>
                ))}
              </div>

              <div className="hidden sm:flex items-center gap-2 text-[10px] font-bold text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-3 rounded-sm bg-lime-300 border border-lime-500 inline-block" />
                  BM 国语
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-3 rounded-sm bg-amber-300 border border-amber-500 inline-block" />
                  BI 英语
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-3 rounded-sm bg-pink-300 border border-pink-400 inline-block" />
                  BC 华语
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  disabled={busySaving}
                  onClick={handleSaveToDb}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-emerald-600/20 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{busySaving ? '保存中...' : '保存至系统数据库'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={isExportingExcel}
                onClick={handleExportExcel}
                className="px-3.5 py-2 rounded-xl bg-teal-600/20 hover:bg-teal-600/30 text-teal-200 border border-teal-500/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isExportingExcel ? '生成中...' : '导出标准版 Excel'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdfPrint}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-amber-300" />
                <span>导出 PDF（楷体打印）</span>
              </button>
            </div>
          </div>

          {/* Unmapped Subject Warning if any */}
          {matrix.unmappedSubjects.length > 0 && (
            <div className="px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                以下原始科目未在内置字典中命中，已保留原名：
                <strong>{matrix.unmappedSubjects.join('、')}</strong>
              </span>
            </div>
          )}

          {/* PI/PM -> Islamic Teacher Linkage Notice */}
          {piTeacher && (summary.byCode['PI/PM'] || 0) > 0 && (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>
                宗教师自动联动：检测到 <strong>PI/PM</strong> 共{' '}
                <strong>{summary.byCode['PI/PM']} 分钟（{Math.round((summary.byCode['PI/PM'] / 30) * 10) / 10} 节）</strong>
                ，保存后 <strong>PI</strong> 节数将自动放入宗教师{' '}
                <strong>
                  {piTeacher.name} ({piTeacher.code})
                </strong>{' '}
                的个人时间表（Lampiran B）及代课检测系统。
              </span>
            </div>
          )}

          {/* Extracted Metadata Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-300">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                学校：<strong className="text-white">万年烟中华公学 SJK(C) Chung Hua Balingian</strong>
              </span>
              <span>
                学年：<strong className="text-cyan-300">{yearDisplay}</strong>
              </span>
              <span>
                班级老师：<strong className="text-white">{guruDisplay}</strong>
              </span>
              <span>
                PPM：<strong className="text-white">{ppmDisplay}</strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-400">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {matrix.timeSlots.length} 个正式时段 · 每日标准 {STANDARD_DAILY_TOTAL_MINUTES} 分钟 · 每周标准 {STANDARD_WEEKLY_TOTAL_MINUTES} 分钟
              </span>
            </div>
          </div>

          {/* 2D Matrix Preview: 星期 × 时间段 */}
          <div className="overflow-x-auto rounded-xl border border-slate-700 shadow-lg">
            <table className="w-full border-collapse text-center">
              <thead>
                <tr className="bg-teal-900 text-white text-[11px] font-black">
                  <th className="py-2.5 px-3 border border-teal-800 sticky left-0 z-10 bg-teal-900 min-w-[100px]">
                    星期 / 时间段
                  </th>
                  {matrix.timeSlots.map((slot) => (
                    <th key={slot.key} className="py-2 px-2 border border-teal-800 min-w-[108px]">
                      <div className="font-mono text-[11px]">
                        {slot.startTime}–{slot.endTime}
                      </div>
                      <div className="text-[10px] font-semibold text-teal-200 mt-0.5">
                        {slot.duration} 分钟
                      </div>
                    </th>
                  ))}
                  <th className="py-2.5 px-3 border border-teal-800 min-w-[84px] bg-teal-950">
                    每日总计
                  </th>
                </tr>
              </thead>
              <tbody>
                {DAYS_OF_WEEK.map((day) => {
                  const segments = getMergedDaySegments(matrix, day);
                  const dTotal = matrix.dailyTotals[day];
                  const isDayOk = dTotal === STANDARD_DAILY_TOTAL_MINUTES;

                  return (
                    <tr key={day} className="border-b border-slate-700">
                      <td className="py-2.5 px-3 border border-slate-700 bg-slate-800 text-white font-black sticky left-0 z-10">
                        <div className="text-xs font-['KaiTi','STKaiti','DFKai-SB','楷体',serif]">
                          {DAY_LABELS_ZH[day]}
                        </div>
                        <div className="text-[10px] text-slate-300 tracking-wider">{day}</div>
                      </td>

                      {segments.map((seg, idx) => {
                        if ('isEmpty' in seg) {
                          return (
                            <td
                              key={`${day}_empty_${idx}`}
                              className="py-2 px-2 border border-slate-700 bg-slate-900 text-slate-500 text-xs"
                            >
                              —
                            </td>
                          );
                        }

                        const label = formatCellLabel(seg.cell, displayMode);
                        return (
                          <td
                            key={`${day}_${seg.cell.slotKey}`}
                            colSpan={seg.colSpan}
                            title={`原始文本：${seg.cell.rawSubject}\n标准代码：${seg.cell.standardCode}\n时段：${seg.startTime}–${seg.endTime} (${seg.totalMinutes} 分钟)\n媒介语：${getLangBadgeText(seg.cell.language)}`}
                            className={`py-2 px-2 border align-middle transition-colors ${getScreenCellClasses(
                              seg.cell.language
                            )}`}
                          >
                            <div
                              className={`font-bold leading-snug ${
                                displayMode === 'CODE'
                                  ? 'text-xs'
                                  : 'text-[11px] font-[\'KaiTi\',\'STKaiti\',\'DFKai-SB\',\'楷体\',serif]'
                              }`}
                            >
                              {label}
                            </div>
                            <div className="mt-1 flex items-center justify-center gap-1.5 text-[9.5px] font-bold opacity-80">
                              <span>{seg.totalMinutes}分</span>
                              {seg.colSpan > 1 && (
                                <span className="px-1 rounded bg-black/10">连堂</span>
                              )}
                              {seg.cell.isUnknown && (
                                <span className="px-1 rounded bg-rose-600 text-white">未映射</span>
                              )}
                            </div>
                          </td>
                        );
                      })}

                      <td
                        className={`py-2.5 px-2 border border-slate-700 font-black text-xs ${
                          isDayOk
                            ? 'bg-emerald-950/90 text-emerald-300'
                            : 'bg-rose-950/90 text-rose-300'
                        }`}
                      >
                        <div>{dTotal} 分</div>
                        <div className="text-[9.5px] font-semibold mt-0.5">
                          {isDayOk ? '✓ 达标' : `差 ${dTotal - STANDARD_DAILY_TOTAL_MINUTES}`}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Weekly Minutes Summary vs SJKC Standard */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <h5 className="text-sm font-black text-white">
                  每周各科目总分钟数汇总 &amp; SJKC Prasekolah 标准课时核对
                </h5>
              </div>
              <div
                className={`px-3 py-1 rounded-lg text-[11px] font-black border flex items-center gap-1.5 ${
                  summary.allCompliant
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                }`}
              >
                {summary.allCompliant ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>全部符合 SJKC 标准（1200 分钟/周）</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      每周总计 {summary.grandTotal} 分钟（标准 {STANDARD_WEEKLY_TOTAL_MINUTES} 分钟）— 请核对差异项
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-slate-300 text-[10px] font-black uppercase border-b border-slate-800">
                    <th className="py-2 px-3 text-left w-24">科目代码</th>
                    <th className="py-2 px-3 text-left">科目名称（双语）</th>
                    <th className="py-2 px-3 text-center w-20 bg-lime-950/40 text-lime-300">BM (分)</th>
                    <th className="py-2 px-3 text-center w-20 bg-amber-950/40 text-amber-300">BI (分)</th>
                    <th className="py-2 px-3 text-center w-20 bg-pink-950/40 text-pink-300">BC (分)</th>
                    <th className="py-2 px-3 text-center w-24">实际总计</th>
                    <th className="py-2 px-3 text-center w-24">SJKC 标准</th>
                    <th className="py-2 px-3 text-center w-28">核对状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {summary.rows.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-900/60">
                      <td className="py-2 px-3 font-mono font-black text-cyan-300">{row.label}</td>
                      <td className="py-2 px-3 text-slate-200">
                        <span className="font-semibold">{row.bmDesc}</span>
                        <span className="text-slate-400 mx-1.5">/</span>
                        <span className="font-['KaiTi','STKaiti','DFKai-SB','楷体',serif] text-sm">
                          {row.zhDesc}
                        </span>
                        {row.breakdownText && (
                          <span className="ml-2 text-[10px] text-cyan-300 font-semibold">
                            （{row.breakdownText}）
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-lime-200">
                        {row.actualBM || '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-amber-200">
                        {row.actualBI || '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-pink-200">
                        {row.actualBC || '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-black text-white">
                        {row.actualTotal}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-slate-400">
                        {row.targetTotal}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {row.status === 'MATCH' ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                            ✓ 符合标准
                          </span>
                        ) : row.status === 'OVER' ? (
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                            超出 +{row.diffTotal} 分
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-bold">
                            缺少 {Math.abs(row.diffTotal)} 分
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {summary.extraSubjects.map((extra) => (
                    <tr key={`extra_${extra.code}`} className="bg-rose-950/15">
                      <td className="py-2 px-3 font-mono font-bold text-rose-300">{extra.code}</td>
                      <td className="py-2 px-3 text-rose-200" colSpan={4}>
                        额外 / 未映射科目（请检查原始 Excel 命名）
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-bold text-rose-200">
                        {extra.minutes}
                      </td>
                      <td className="py-2 px-3 text-center text-slate-500">—</td>
                      <td className="py-2 px-3 text-center">
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[10px] font-bold">
                          额外项目
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-900/95 border-t-2 border-slate-700 font-black text-white">
                    <td className="py-2.5 px-3" colSpan={2}>
                      每周总课时合计
                      <span className="ml-2 text-[10px] font-normal text-slate-400">
                        （教学媒介语标准：BM {STANDARD_LANG_TOTAL_MINUTES} / BI {STANDARD_LANG_TOTAL_MINUTES} / BC {STANDARD_LANG_TOTAL_MINUTES}，共享/BB {summary.totalShared} 分）
                      </span>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-center font-mono ${
                        summary.totalBM === STANDARD_LANG_TOTAL_MINUTES ? 'text-lime-300' : 'text-rose-300'
                      }`}
                    >
                      {summary.totalBM}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-center font-mono ${
                        summary.totalBI === STANDARD_LANG_TOTAL_MINUTES ? 'text-amber-300' : 'text-rose-300'
                      }`}
                    >
                      {summary.totalBI}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-center font-mono ${
                        summary.totalBC === STANDARD_LANG_TOTAL_MINUTES ? 'text-pink-300' : 'text-rose-300'
                      }`}
                    >
                      {summary.totalBC}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-cyan-300">
                      {summary.grandTotal}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-300">
                      {STANDARD_WEEKLY_TOTAL_MINUTES}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {summary.grandTotal === STANDARD_WEEKLY_TOTAL_MINUTES ? (
                        <span className="text-emerald-300 text-[11px]">✓ 1200 分钟</span>
                      ) : (
                        <span className="text-amber-300 text-[11px]">
                          差 {summary.grandTotal - STANDARD_WEEKLY_TOTAL_MINUTES} 分
                        </span>
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Dedicated A4 Landscape Printable / PDF Export Sheet (KaiTi Font & School Letterhead) */}
          <div className="pra-matrix-print-sheet hidden print:block bg-white text-black font-['KaiTi','STKaiti','DFKai-SB','楷体',serif]">
            <div className="text-center border-b-2 border-black pb-2 mb-3">
              <div className="text-xl font-bold tracking-wider">
                万年烟中华公学 SJK(C) Chung Hua Balingian
              </div>
              <div className="text-sm font-bold mt-0.5">
                学前教育班时间表 · JADUAL WAKTU {(baseDoc.className || 'PRASEKOLAH INSPIRASI').toUpperCase()} ({yearDisplay})
              </div>
              <div className="text-xs mt-1 flex items-center justify-center gap-8">
                <span>班级老师 Guru Kelas：{guruDisplay}</span>
                <span>助理 PPM：{ppmDisplay}</span>
              </div>
              <div className="text-[10px] mt-1 flex items-center justify-center gap-4">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-3 h-2.5 border border-black bg-[#d9f99d] print-color-exact" />
                  BM 国语教学
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-3 h-2.5 border border-black bg-[#fef08a] print-color-exact" />
                  BI 英语教学
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-3 h-2.5 border border-black bg-[#fbcfe8] print-color-exact" />
                  BC 华语教学
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-3 h-2.5 border border-black bg-white print-color-exact" />
                  共享 / 自由游戏
                </span>
              </div>
            </div>

            <table className="w-full border-collapse text-center text-[10px]">
              <thead>
                <tr className="bg-slate-200 print-color-exact">
                  <th className="border border-black py-1.5 px-1.5 font-bold w-20">
                    星期 / 时间段
                  </th>
                  {matrix.timeSlots.map((slot) => (
                    <th key={`p_${slot.key}`} className="border border-black py-1 px-1 font-bold">
                      <div>
                        {slot.startTime}–{slot.endTime}
                      </div>
                      <div className="text-[9px] font-normal">({slot.duration} 分)</div>
                    </th>
                  ))}
                  <th className="border border-black py-1.5 px-1 font-bold w-14">每日合计</th>
                </tr>
              </thead>
              <tbody>
                {DAYS_OF_WEEK.map((day) => {
                  const segments = getMergedDaySegments(matrix, day);
                  return (
                    <tr key={`p_${day}`}>
                      <td className="border border-black py-2 px-1 font-bold bg-slate-100 print-color-exact">
                        <div>{DAY_LABELS_ZH[day]}</div>
                        <div className="text-[9px]">{day}</div>
                      </td>
                      {segments.map((seg, idx) => {
                        if ('isEmpty' in seg) {
                          return (
                            <td key={`pe_${day}_${idx}`} className="border border-black py-2 px-1">
                              -
                            </td>
                          );
                        }
                        return (
                          <td
                            key={`pc_${day}_${seg.cell.slotKey}`}
                            colSpan={seg.colSpan}
                            className={`border border-black py-1.5 px-1 print-color-exact ${getPrintCellClasses(
                              seg.cell.language
                            )}`}
                          >
                            <div className="font-bold leading-tight">
                              {formatCellLabel(seg.cell, displayMode)}
                            </div>
                            <div className="text-[8.5px] mt-0.5">{seg.totalMinutes} 分钟</div>
                          </td>
                        );
                      })}
                      <td className="border border-black py-2 px-1 font-bold">
                        {matrix.dailyTotals[day]} 分
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="mt-4">
              <div className="text-xs font-bold mb-1">
                每周科目课时汇总与 SJKC 标准核对 (Analisis Peruntukkan Mingguan — 标准 1200 分钟/周)
              </div>
              <table className="w-full border-collapse text-[9.5px]">
                <thead>
                  <tr className="bg-slate-200 print-color-exact">
                    <th className="border border-black py-1 px-1.5 w-16">代码</th>
                    <th className="border border-black py-1 px-2 text-left">科目名称（双语）</th>
                    <th className="border border-black py-1 px-1 w-14">BM</th>
                    <th className="border border-black py-1 px-1 w-14">BI</th>
                    <th className="border border-black py-1 px-1 w-14">BC</th>
                    <th className="border border-black py-1 px-1 w-16">实际总计</th>
                    <th className="border border-black py-1 px-1 w-16">SJKC 标准</th>
                    <th className="border border-black py-1 px-1.5 w-20">核对状态</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((row) => (
                    <tr key={`pr_${row.key}`}>
                      <td className="border border-black py-0.5 px-1 text-center font-bold">
                        {row.label}
                      </td>
                      <td className="border border-black py-0.5 px-2">
                        {row.bmDesc} / {row.zhDesc}
                        {row.breakdownText ? ` (${row.breakdownText})` : ''}
                      </td>
                      <td className="border border-black py-0.5 px-1 text-center">
                        {row.actualBM || '-'}
                      </td>
                      <td className="border border-black py-0.5 px-1 text-center">
                        {row.actualBI || '-'}
                      </td>
                      <td className="border border-black py-0.5 px-1 text-center">
                        {row.actualBC || '-'}
                      </td>
                      <td className="border border-black py-0.5 px-1 text-center font-bold">
                        {row.actualTotal}
                      </td>
                      <td className="border border-black py-0.5 px-1 text-center">
                        {row.targetTotal}
                      </td>
                      <td className="border border-black py-0.5 px-1 text-center font-bold">
                        {row.status === 'MATCH'
                          ? '符合 ✓'
                          : row.status === 'OVER'
                          ? `+${row.diffTotal} 分`
                          : `${row.diffTotal} 分`}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold print-color-exact">
                    <td className="border border-black py-1 px-2" colSpan={2}>
                      每周总课时合计（含共享/BB {summary.totalShared} 分）
                    </td>
                    <td className="border border-black py-1 px-1 text-center">{summary.totalBM}</td>
                    <td className="border border-black py-1 px-1 text-center">{summary.totalBI}</td>
                    <td className="border border-black py-1 px-1 text-center">{summary.totalBC}</td>
                    <td className="border border-black py-1 px-1 text-center">{summary.grandTotal}</td>
                    <td className="border border-black py-1 px-1 text-center">
                      {STANDARD_WEEKLY_TOTAL_MINUTES}
                    </td>
                    <td className="border border-black py-1 px-1 text-center">
                      {summary.grandTotal === STANDARD_WEEKLY_TOTAL_MINUTES ? '符合 ✓' : '待核对'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
