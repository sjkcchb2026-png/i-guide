import React, { useState } from 'react';
import {
  TimetableVersionRecord,
  computeNextVersionNumber,
  formatDefaultVersionLabel,
  toChineseVersionNumber,
} from '../../utils/timetableVersions';
import {
  History,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Eye,
  CheckCircle2,
  Trash2,
  Edit3,
  Check,
  X,
  RotateCcw,
  RefreshCw,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';

interface TimetableVersionBarProps {
  versions: TimetableVersionRecord[];
  isLoading: boolean;
  isSaving: boolean;
  previewingVersionId: string | null;
  onSaveNewVersion: (customLabel?: string, note?: string) => Promise<void>;
  onPreviewVersion: (version: TimetableVersionRecord) => void;
  onExitPreview: () => void;
  onActivateVersion: (version: TimetableVersionRecord) => Promise<void>;
  onActivateCurrentDraft: () => Promise<void>;
  onOverwriteVersionWithCurrent: (versionId: string) => Promise<void>;
  onRenameVersion: (versionId: string, nextLabel: string, nextNote: string) => Promise<void>;
  onDeleteVersion: (versionId: string) => Promise<void>;
}

function formatDateTimeShort(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ms-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const TimetableVersionBar: React.FC<TimetableVersionBarProps> = ({
  versions,
  isLoading,
  isSaving,
  previewingVersionId,
  onSaveNewVersion,
  onPreviewVersion,
  onExitPreview,
  onActivateVersion,
  onActivateCurrentDraft,
  onOverwriteVersionWithCurrent,
  onRenameVersion,
  onDeleteVersion,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
  const [newLabelInput, setNewLabelInput] = useState<string>('');
  const [newNoteInput, setNewNoteInput] = useState<string>('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState<string>('');
  const [editNote, setEditNote] = useState<string>('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);
  const [confirmActivateId, setConfirmActivateId] = useState<string | null>(null);

  const nextVersionNumber = computeNextVersionNumber(versions);
  const nextDefaultLabel = formatDefaultVersionLabel(nextVersionNumber);
  const activePreviewVersion = previewingVersionId
    ? versions.find((v) => v.id === previewingVersionId) || null
    : null;

  const handleOpenCreateForm = () => {
    setNewLabelInput(nextDefaultLabel);
    setNewNoteInput('');
    setShowCreateForm(true);
    setIsExpanded(true);
  };

  const handleConfirmCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveNewVersion(newLabelInput.trim() || nextDefaultLabel, newNoteInput.trim());
    setShowCreateForm(false);
    setNewLabelInput('');
    setNewNoteInput('');
  };

  const handleQuickSave = async () => {
    await onSaveNewVersion(nextDefaultLabel, '');
  };

  const handleStartEdit = (ver: TimetableVersionRecord) => {
    setEditingId(ver.id);
    setEditLabel(ver.versionLabel);
    setEditNote(ver.note || '');
    setConfirmDeleteId(null);
    setConfirmOverwriteId(null);
    setConfirmActivateId(null);
  };

  const handleSaveEdit = async (verId: string) => {
    if (!editLabel.trim()) return;
    await onRenameVersion(verId, editLabel.trim(), editNote.trim());
    setEditingId(null);
  };

  return (
    <div
      className={`rounded-2xl border transition-colors print:hidden ${
        activePreviewVersion
          ? 'bg-amber-950/40 border-amber-500/60 shadow-lg shadow-amber-950/20'
          : 'bg-slate-900/90 border-slate-800'
      }`}
    >
      {/* Top Bar */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center border ${
              activePreviewVersion
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                : 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
            }`}
          >
            <History className="w-4 h-4" />
          </div>

          <div className="flex flex-col">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-black text-white tracking-wide">
                Versi Jadual · 课表版本管理
              </span>
              {activePreviewVersion ? (
                <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11px] font-black">
                  Sedang Buka: {activePreviewVersion.versionLabel} (未覆盖正式课表)
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-bold">
                  {versions.length > 0
                    ? `${versions.length} Versi Disimpan · 已存 ${versions.length} 个版本`
                    : 'Belum ada versi disimpan · 尚未保存任何版本'}
                </span>
              )}
            </div>
            {activePreviewVersion && (
              <span className="text-[11px] text-amber-200/80 font-medium mt-0.5">
                Anda sedang melihat salinan versi ini. Jadual rasmi di pangkalan data kekal selamat sehingga anda klik &quot;Jadikan Jadual Aktif&quot;.
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {activePreviewVersion && (
            <>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => onOverwriteVersionWithCurrent(activePreviewVersion.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
                title="Simpan suntingan semasa ke versi ini"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Kemas Kini Versi · 更新此版本</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={onActivateCurrentDraft}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black transition cursor-pointer"
                title="Guna versi ini sebagai Jadual Rasmi Semasa"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Jadikan Jadual Aktif · 设为当前正式课表</span>
              </button>

              <button
                type="button"
                onClick={onExitPreview}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-xs font-bold transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Kembali ke Jadual Semasa · 返回正式课表</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={isSaving}
            onClick={handleQuickSave}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-black transition shadow-sm shadow-blue-600/30 cursor-pointer"
            title={`Simpan jadual pada skrin sekarang sebagai ${nextDefaultLabel}`}
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>
              {isSaving
                ? 'Menyimpan...'
                : `Simpan Versi ${nextVersionNumber} · 存为第${toChineseVersionNumber(nextVersionNumber)}版本`}
            </span>
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleOpenCreateForm}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition cursor-pointer"
            title="Simpan versi dengan nama / catatan tersuai"
          >
            <Edit3 className="w-3.5 h-3.5 text-blue-400" />
            <span>Namakan · 自定义命名</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-700 text-xs font-bold transition cursor-pointer"
          >
            <span>Senarai ({versions.length})</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable Versions Panel */}
      {isExpanded && (
        <div className="px-4 pb-4 pt-3 border-t border-slate-800/80 space-y-3">
          {/* Custom Save New Version Form */}
          {showCreateForm && (
            <form
              onSubmit={handleConfirmCreate}
              className="p-3.5 rounded-xl bg-slate-950/90 border border-blue-500/40 flex flex-col md:flex-row items-stretch md:items-end gap-3"
            >
              <div className="flex-1 space-y-1">
                <label className="block text-[11px] font-bold text-slate-300">
                  Nama Versi · 版本名称
                </label>
                <input
                  type="text"
                  value={newLabelInput}
                  onChange={(e) => setNewLabelInput(e.target.value)}
                  placeholder={nextDefaultLabel}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs font-bold focus:border-blue-500 outline-none"
                />
              </div>
              <div className="flex-1 space-y-1">
                <label className="block text-[11px] font-bold text-slate-300">
                  Catatan (Pilihan) · 备注 (可选)
                </label>
                <input
                  type="text"
                  value={newNoteInput}
                  onChange={(e) => setNewNoteInput(e.target.value)}
                  placeholder="Contoh: Susunan PJ W1 + 0 konflik"
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs focus:border-blue-500 outline-none"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Simpan · 保存</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Batal</span>
                </button>
              </div>
            </form>
          )}

          {/* Loading / Empty / List */}
          {isLoading ? (
            <div className="py-4 text-center text-xs text-slate-400 font-bold">
              Memuatkan senarai versi jadual...
            </div>
          ) : versions.length === 0 ? (
            <div className="py-5 px-4 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-1">
              <p className="text-xs font-bold text-slate-300">
                Tiada versi disimpan lagi untuk sesi ini.
              </p>
              <p className="text-[11px] text-slate-400">
                Klik &quot;Simpan Versi 1 · 存为第一版本&quot; di atas untuk menyimpan salinan jadual semasa tanpa menjejaskan jadual sedia ada.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2">
              {versions.map((ver) => {
                const isPreviewing = ver.id === previewingVersionId;
                const isEditing = ver.id === editingId;
                const clashCount = ver.clashesCount ?? 0;
                const emptyCount = ver.emptySlotsCount ?? 0;

                return (
                  <div
                    key={ver.id}
                    className={`p-3 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition ${
                      isPreviewing
                        ? 'bg-amber-950/35 border-amber-500/60'
                        : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-blue-500/60 text-white text-xs font-bold outline-none"
                          placeholder="Nama versi"
                        />
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs outline-none"
                          placeholder="Catatan (pilihan)"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(ver.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-black shrink-0 ${
                            isPreviewing
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-indigo-600/25 border border-indigo-500/40 text-indigo-200'
                          }`}
                        >
                          V{ver.versionNumber}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-white truncate">
                              {ver.versionLabel}
                            </span>
                            {isPreviewing && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-black">
                                SEDANG DIBUKA
                              </span>
                            )}
                            {clashCount === 0 && emptyCount === 0 ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                                <Sparkles className="w-2.5 h-2.5" />
                                0 Konflik · 0 Kosong
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] font-bold">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                {clashCount} Konflik · {emptyCount} Kosong
                              </span>
                            )}
                            {ver.storageSource === 'LOCAL' && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px] font-bold">
                                Simpanan Tempatan
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                            <span>Disimpan: {formatDateTimeShort(ver.updatedAt || ver.createdAt)}</span>
                            {ver.createdByName && <span>Oleh: {ver.createdByName}</span>}
                            {ver.note && (
                              <span className="text-slate-300 font-medium">
                                Catatan: {ver.note}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Per-Version Actions */}
                    {!isEditing && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {isPreviewing ? (
                          <button
                            type="button"
                            onClick={onExitPreview}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Tutup · 返回</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setConfirmOverwriteId(null);
                              setConfirmActivateId(null);
                              onPreviewVersion(ver);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-700 text-[11px] font-bold cursor-pointer"
                            title="Buka & semak versi ini tanpa mengubah jadual rasmi"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Buka · 查看</span>
                          </button>
                        )}

                        {confirmActivateId === ver.id ? (
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-950 border border-emerald-600/60">
                            <span className="text-[10px] font-bold text-emerald-200">
                              Jadikan Aktif?
                            </span>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={async () => {
                                await onActivateVersion(ver);
                                setConfirmActivateId(null);
                              }}
                              className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmActivateId(null)}
                              className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmActivateId(ver.id);
                              setConfirmDeleteId(null);
                              setConfirmOverwriteId(null);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-600/40 text-[11px] font-bold cursor-pointer"
                            title="Tetapkan versi ini sebagai jadual rasmi sekolah"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Aktifkan · 设为正式</span>
                          </button>
                        )}

                        {confirmOverwriteId === ver.id ? (
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-950 border border-indigo-500/60">
                            <span className="text-[10px] font-bold text-indigo-200">
                              Ganti V{ver.versionNumber}?
                            </span>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={async () => {
                                await onOverwriteVersionWithCurrent(ver.id);
                                setConfirmOverwriteId(null);
                              }}
                              className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black cursor-pointer"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmOverwriteId(null)}
                              className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmOverwriteId(ver.id);
                              setConfirmDeleteId(null);
                              setConfirmActivateId(null);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/15 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-[11px] font-bold cursor-pointer"
                            title="Kemas kini versi ini dengan jadual semasa pada skrin"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Kemas Kini</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleStartEdit(ver)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                          title="Ubah nama versi / 重命名"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        {confirmDeleteId === ver.id ? (
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-950 border border-rose-600/60">
                            <span className="text-[10px] font-bold text-rose-200">
                              Padam?
                            </span>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={async () => {
                                await onDeleteVersion(ver.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black cursor-pointer"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(ver.id);
                              setConfirmOverwriteId(null);
                              setConfirmActivateId(null);
                            }}
                            className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 text-rose-300 border border-rose-800/50 cursor-pointer"
                            title="Padam versi ini / 删除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default TimetableVersionBar;
