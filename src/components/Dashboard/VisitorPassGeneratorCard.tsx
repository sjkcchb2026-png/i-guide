import React, { useState, useEffect } from 'react';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  setPersistence,
  inMemoryPersistence,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  addDoc,
  Timestamp,
} from 'firebase/firestore';
import { firebaseConfig, db } from '../../firebase';
import { UserProfile, VisitorPassRecord } from '../../types';
import {
  Key,
  Clock,
  Copy,
  CheckCircle2,
  Ban,
  ShieldAlert,
  Eye,
  Building2,
  Sparkles,
  ExternalLink,
  X,
  RefreshCw,
} from 'lucide-react';

interface VisitorPassGeneratorCardProps {
  currentUser?: UserProfile | null;
  schoolCode: string;
  schoolName?: string;
}

export function parseFirestoreTimestampMs(ts: any): number {
  if (!ts) return 0;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  if (typeof ts === 'number') return ts;
  const parsed = Date.parse(String(ts));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatCountdownMMSS(remainingMs: number): string {
  if (remainingMs <= 0) return '00:00';
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const VisitorPassGeneratorCard: React.FC<VisitorPassGeneratorCardProps> = ({
  currentUser,
  schoolCode,
  schoolName = 'SJK(C) Chung Hua Balingian',
}) => {
  const [agencyNote, setAgencyNote] = useState<string>('Pegawai PPD Mukah / Jemaah Nazir');
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [passes, setPasses] = useState<VisitorPassRecord[]>([]);
  const [activeGeneratedPass, setActiveGeneratedPass] = useState<
    (VisitorPassRecord & { plainPassword: string }) | null
  >(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [revokingUid, setRevokingUid] = useState<string | null>(null);

  // Strict check: only Guru Besar / Principal / System Admin can view or use this generator
  const roleUpper = String(currentUser?.role || '').toUpperCase();
  const isGuruBesarOrAdmin =
    (roleUpper === 'PRINCIPAL' ||
      roleUpper === 'GURU_BESAR' ||
      roleUpper === 'ADMIN' ||
      roleUpper === 'SYSTEM_ADMIN' ||
      currentUser?.category === 'PRINCIPAL') &&
    roleUpper !== 'INSPECTOR';

  // 1-second tick for real-time MM:SS countdown
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Real-time subscription to visitor_passes collection
  useEffect(() => {
    if (!isGuruBesarOrAdmin) return;
    const unsub = onSnapshot(
      collection(db, 'visitor_passes'),
      (snap) => {
        const list: VisitorPassRecord[] = [];
        snap.forEach((d) => {
          const data = d.data() as VisitorPassRecord;
          if (!data.schoolCode || data.schoolCode === 'YCC3404' || data.schoolCode === schoolCode) {
            list.push({
              ...data,
              uid: data.uid || d.id,
            });
          }
        });
        list.sort(
          (a, b) => parseFirestoreTimestampMs(b.createdAt) - parseFirestoreTimestampMs(a.createdAt)
        );
        setPasses(list);
      },
      (err) => {
        console.warn('visitor_passes listener error:', err);
      }
    );
    return () => unsub();
  }, [isGuruBesarOrAdmin, schoolCode]);

  if (!isGuruBesarOrAdmin) {
    return null;
  }

  const generateVisitorCodeAndPassword = (note: string) => {
    const upper = note.toUpperCase();
    let prefix = 'PPD';
    if (upper.includes('NAZIR')) prefix = 'NZR';
    else if (upper.includes('JPN')) prefix = 'JPN';
    else if (upper.includes('KPM')) prefix = 'KPM';
    const digits4 = Math.floor(1000 + Math.random() * 9000);
    const visitorCode = `${prefix}-${digits4}`;

    const prefixes = ['KPM', 'PPD', 'CHB', 'JPN'];
    const pwPrefix = prefixes[Math.floor(Math.random() * prefixes.length)];
    const pwDigits = Math.floor(100 + Math.random() * 900);
    const plainPassword = `${pwPrefix}${pwDigits}`; // 6 characters e.g. KPM739

    return { visitorCode, plainPassword };
  };

  const handleGenerateVisitorPass = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanNote = agencyNote.trim() || 'Pegawai PPD / JPN / Jemaah Nazir';

    setIsGenerating(true);
    try {
      const { visitorCode, plainPassword } = generateVisitorCodeAndPassword(cleanNote);
      const internalEmail = `${visitorCode.toLowerCase()}@visitor.sjkcchb.edu.my`;

      // Initialize isolated secondary Firebase App instance so Principal's session is NEVER signed out
      const secondaryApp =
        getApps().find((a) => a.name === 'VisitorProvisioner') ||
        initializeApp(firebaseConfig, 'VisitorProvisioner');
      const secondaryAuth = getAuth(secondaryApp);
      await setPersistence(secondaryAuth, inMemoryPersistence);

      const userCred = await createUserWithEmailAndPassword(
        secondaryAuth,
        internalEmail,
        plainPassword
      );
      const newUid = userCred.user.uid;

      // Immediately sign out secondary Auth instance
      await signOut(secondaryAuth).catch(() => {});

      const createdDate = new Date();
      const expiresDate = new Date(createdDate.getTime() + durationMinutes * 60 * 1000);
      const createdAtTs = Timestamp.fromDate(createdDate);
      const expiresAtTs = Timestamp.fromDate(expiresDate);

      const userPayload = {
        uid: newUid,
        name: `${cleanNote} (${visitorCode})`,
        email: internalEmail,
        schoolCode: 'YCC3404',
        role: 'INSPECTOR' as const,
        visitorCode,
        agencyNote: cleanNote,
        durationMinutes,
        active: true,
        createdAt: createdAtTs,
        expiresAt: expiresAtTs,
        createdByUid: currentUser?.uid || '',
        createdByName: currentUser?.name || 'Guru Besar',
      };

      const passPayload: VisitorPassRecord = {
        uid: newUid,
        schoolCode: 'YCC3404',
        role: 'INSPECTOR',
        visitorCode,
        tempPassword: plainPassword,
        email: internalEmail,
        agencyNote: cleanNote,
        durationMinutes,
        active: true,
        createdByUid: currentUser?.uid || '',
        createdByName: currentUser?.name || 'Guru Besar',
        createdAt: createdAtTs,
        expiresAt: expiresAtTs,
      };

      // Write using primary db (authenticated as Guru Besar)
      await Promise.all([
        setDoc(doc(db, 'users', newUid), userPayload, { merge: true }),
        setDoc(doc(db, 'visitor_passes', newUid), passPayload, { merge: true }),
        addDoc(collection(db, 'audit_trail'), {
          schoolCode: 'YCC3404',
          action_type: 'GENERATE_VISITOR_PASS',
          target_collection: 'visitor_passes',
          target_id: newUid,
          performed_by: currentUser?.email || currentUser?.name || 'Guru Besar',
          timestamp: createdDate.toISOString(),
          details: `Jana Pas Pelawat Sementara ${visitorCode} (${cleanNote}) untuk ${durationMinutes} minit.`,
        }).catch(() => {}),
      ]);

      setActiveGeneratedPass({
        ...passPayload,
        plainPassword,
      });
    } catch (err: any) {
      console.error('Failed to generate visitor pass:', err);
      setErrorMsg(
        `Gagal menjana Pas Pelawat: ${err?.message || 'Sila cuba sekali lagi.'}`
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRevokeImmediately = async (pass: VisitorPassRecord) => {
    setRevokingUid(pass.uid);
    try {
      const nowTs = Timestamp.now();
      await Promise.all([
        updateDoc(doc(db, 'visitor_passes', pass.uid), {
          active: false,
          expiresAt: nowTs,
          revokedAt: nowTs,
        }),
        updateDoc(doc(db, 'users', pass.uid), {
          active: false,
          expiresAt: nowTs,
        }),
        addDoc(collection(db, 'audit_trail'), {
          schoolCode: 'YCC3404',
          action_type: 'REVOKE_VISITOR_PASS',
          target_collection: 'visitor_passes',
          target_id: pass.uid,
          performed_by: currentUser?.email || currentUser?.name || 'Guru Besar',
          timestamp: new Date().toISOString(),
          details: `Tamatkan serta-merta Pas Pelawat ${pass.visitorCode} (${pass.agencyNote}).`,
        }).catch(() => {}),
      ]);

      if (activeGeneratedPass?.uid === pass.uid) {
        setActiveGeneratedPass((prev) =>
          prev ? { ...prev, active: false, expiresAt: nowTs } : null
        );
      }
    } catch (err: any) {
      console.error('Failed to revoke visitor pass:', err);
      setErrorMsg(`Gagal menamatkan pas pelawat: ${err?.message || ''}`);
    } finally {
      setRevokingUid(null);
    }
  };

  const buildShareText = (pass: VisitorPassRecord, pw?: string) => {
    const originUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://gen-lang-client-0384285333.web.app';
    const passwordText = pw || pass.tempPassword || '******';
    const expMs = parseFirestoreTimestampMs(pass.expiresAt);
    const expTimeStr = expMs
      ? new Date(expMs).toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' })
      : '';
    return [
      `🏛️ *PAS PELAWAT SEMENTARA iSEPADU AI*`,
      `🏫 Sekolah: *${schoolName} (YCC3404)*`,
      `👤 Pegawai / Agensi: *${pass.agencyNote}*`,
      `────────────────────`,
      `🌐 Pautan Sistem: ${originUrl}`,
      `🚪 Tab Log Masuk: *🏛️ Pegawai Pelawat (PPD / JPN / Nazir)*`,
      `🆔 ID Pelawat: *${pass.visitorCode}*`,
      `🔑 Kata Laluan Sementara: *${passwordText}*`,
      `⏱️ Tempoh Sah: *${pass.durationMinutes || 60} Minit* (Tamat pada ${expTimeStr})`,
      `👁️ Mod Akses: *Baca Sahaja (Read-Only) · Tamat Automatik*`,
    ].join('\n');
  };

  const handleCopyAndWhatsApp = async (pass: VisitorPassRecord, pw?: string, openWa = false) => {
    const text = buildShareText(pass, pw);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(pass.uid);
      setTimeout(() => setCopiedId(null), 3500);
    } catch {
      // Fallback copy
    }
    if (openWa && typeof window !== 'undefined') {
      const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const activePasses = passes.filter((p) => {
    const expMs = parseFirestoreTimestampMs(p.expiresAt);
    return p.active !== false && expMs > nowMs;
  });

  const expiredPasses = passes
    .filter((p) => {
      const expMs = parseFirestoreTimestampMs(p.expiresAt);
      return p.active === false || expMs <= nowMs;
    })
    .slice(0, 8);

  const originUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://gen-lang-client-0384285333.web.app';

  return (
    <div className="bg-gradient-to-r from-amber-50 via-yellow-50/90 to-amber-50 border-2 border-amber-300 rounded-3xl p-6 shadow-md mb-8">
      {/* Header & Generator Form */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-amber-200">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shadow-md shrink-0">
            <Key className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-black uppercase tracking-tight text-slate-900">
                Pas Pelawat Sementara Pegawai PPD / JPN / Nazir
              </h3>
              <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-900 text-[11px] font-black uppercase">
                👁️ Mod Baca Sahaja · Tamat Automatik
              </span>
              <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-amber-300 text-[11px] font-black">
                {activePasses.length} Aktif Sekarang
              </span>
            </div>
            <p className="text-xs text-slate-600 font-medium mt-1">
              Jana ID Pelawat &amp; Kata Laluan Sementara 1-klik untuk pegawai pemantau tanpa menjejaskan sesi log masuk Guru Besar. Akaun pelawat hanya boleh melihat data (Read-Only), menyembunyikan Rekod Sulit Rotan, dan log keluar automatik sebaik sahaja tamat tempoh.
            </p>
          </div>
        </div>
      </div>

      {/* Generator Controls */}
      <form onSubmit={handleGenerateVisitorPass} className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
        <div className="lg:col-span-6">
          <label className="block text-xs font-black uppercase text-slate-700 mb-1.5">
            Catatan / Nama Agensi Pegawai Pemantau
          </label>
          <div className="relative">
            <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={agencyNote}
              onChange={(e) => setAgencyNote(e.target.value)}
              placeholder="Contoh: Pegawai PPD Mukah / Jemaah Nazir"
              required
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-amber-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {[
              'Pegawai PPD Mukah',
              'Pegawai JPN Sarawak',
              'Jemaah Nazir KPM',
              'Pegawai SISC+ / SIP+',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAgencyNote(preset)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-200 text-[11px] font-bold text-slate-700 transition cursor-pointer"
              >
                + {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3">
          <label className="block text-xs font-black uppercase text-slate-700 mb-1.5">
            Tempoh Sah Akses
          </label>
          <div className="relative">
            <Clock className="w-4 h-4 text-amber-600 absolute left-3.5 top-3" />
            <select
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-amber-300 rounded-xl text-sm font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer"
            >
              <option value={30}>30 Minit</option>
              <option value={60}>1 Jam (60 Minit) — Piawai</option>
              <option value={120}>2 Jam (120 Minit)</option>
            </select>
          </div>
          <p className="text-[11px] text-slate-500 mt-1 font-medium">
            Tamat &amp; log keluar automatik apabila masa 00:00
          </p>
        </div>

        <div className="lg:col-span-3">
          <button
            type="submit"
            disabled={isGenerating}
            className="w-full py-3 px-4 bg-slate-900 hover:bg-slate-800 text-amber-300 font-black text-xs sm:text-sm rounded-xl shadow-lg transition disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isGenerating ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                <span>Menjana Pas Pelawat...</span>
              </>
            ) : (
              <>
                <Key className="w-4 h-4 text-amber-400" />
                <span>🔑 Jana ID &amp; Kata Laluan Pelawat</span>
              </>
            )}
          </button>
        </div>
      </form>

      {errorMsg && (
        <div className="mt-4 p-3.5 bg-rose-50 border border-rose-300 rounded-2xl text-rose-800 text-xs font-bold flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Newly Generated Visitor Pass Modal / Card */}
      {activeGeneratedPass && (
        <div className="mt-6 bg-slate-950 text-white border-2 border-amber-400 rounded-3xl p-6 shadow-2xl relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <span className="px-3 py-1 rounded-full bg-amber-500 text-slate-950 font-black text-xs uppercase flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Kad Pas Pelawat Sementara Siap Dijana
              </span>
              <span className="text-xs text-slate-300 font-bold">
                {activeGeneratedPass.agencyNote}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveGeneratedPass(null)}
              className="text-slate-400 hover:text-white text-xs font-bold flex items-center gap-1 self-end sm:self-auto cursor-pointer"
            >
              <X className="w-4 h-4" /> Tutup Kad
            </button>
          </div>

          {(() => {
            const expMs = parseFirestoreTimestampMs(activeGeneratedPass.expiresAt);
            const remMs = Math.max(0, expMs - nowMs);
            const isExpired = activeGeneratedPass.active === false || remMs <= 0;
            return (
              <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                  <span className="text-[11px] font-bold uppercase text-slate-400 block">
                    Pautan Rasmi Sistem
                  </span>
                  <span className="text-xs font-mono font-bold text-blue-300 break-all mt-1 block">
                    {originUrl}
                  </span>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Pilih tab: 🏛️ Pegawai Pelawat
                  </span>
                </div>

                <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-4">
                  <span className="text-[11px] font-bold uppercase text-amber-300 block">
                    ID Pelawat (Akaun)
                  </span>
                  <span className="text-2xl font-mono font-black text-white tracking-wider mt-1 block">
                    {activeGeneratedPass.visitorCode}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Role: INSPECTOR (Baca Sahaja)
                  </span>
                </div>

                <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4">
                  <span className="text-[11px] font-bold uppercase text-emerald-300 block">
                    Kata Laluan Sementara
                  </span>
                  <span className="text-2xl font-mono font-black text-emerald-400 tracking-widest mt-1 block">
                    {activeGeneratedPass.plainPassword}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    6 Aksara Rawak Selamat
                  </span>
                </div>

                <div className="bg-slate-900 border border-amber-500/50 rounded-2xl p-4 flex flex-col justify-between">
                  <span className="text-[11px] font-bold uppercase text-amber-300 block">
                    Masa Berbaki (Countdown)
                  </span>
                  <div className="text-2xl font-mono font-black text-amber-400 mt-1 flex items-center gap-2">
                    <Clock className="w-5 h-5 animate-pulse" />
                    <span>{isExpired ? 'TAMAT (00:00)' : formatCountdownMMSS(remMs)}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Log keluar paksa apabila 00:00
                  </span>
                </div>
              </div>
            );
          })()}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  handleCopyAndWhatsApp(
                    activeGeneratedPass,
                    activeGeneratedPass.plainPassword,
                    false
                  )
                }
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg transition cursor-pointer"
              >
                {copiedId === activeGeneratedPass.uid ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-slate-950" />
                    <span>Info Pas Disalin ke Papan Klip!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>📋 Salin Info &amp; Hantar WhatsApp</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  handleCopyAndWhatsApp(
                    activeGeneratedPass,
                    activeGeneratedPass.plainPassword,
                    true
                  )
                }
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center gap-1.5 shadow transition cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka WhatsApp Web</span>
              </button>
            </div>

            {activeGeneratedPass.active !== false &&
              parseFirestoreTimestampMs(activeGeneratedPass.expiresAt) > nowMs && (
                <button
                  type="button"
                  disabled={revokingUid === activeGeneratedPass.uid}
                  onClick={() => handleRevokeImmediately(activeGeneratedPass)}
                  className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs flex items-center gap-1.5 shadow transition cursor-pointer disabled:opacity-50"
                >
                  <Ban className="w-4 h-4" />
                  <span>🚫 Tamatkan Serta-Merta</span>
                </button>
              )}
          </div>
        </div>
      )}

      {/* Real-time Active & Expired Visitor Passes Table */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Active Visitor Passes */}
        <div className="bg-white border border-amber-200 rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-black uppercase text-slate-800 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
              <span>Senarai Pas Pelawat Aktif ({activePasses.length})</span>
            </h4>
            <span className="text-[11px] font-bold text-slate-500">Pemantauan Masa Nyata</span>
          </div>

          {activePasses.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400 font-medium bg-slate-50 rounded-xl border border-dashed border-slate-200">
              Tiada pegawai pelawat yang sedang aktif buat masa ini.
            </div>
          ) : (
            <div className="space-y-2.5">
              {activePasses.map((pass) => {
                const expMs = parseFirestoreTimestampMs(pass.expiresAt);
                const remMs = Math.max(0, expMs - nowMs);
                return (
                  <div
                    key={pass.uid}
                    className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-sm text-slate-900 bg-amber-200/80 px-2 py-0.5 rounded-md">
                          {pass.visitorCode}
                        </span>
                        {pass.tempPassword && (
                          <span className="font-mono font-bold text-xs text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md">
                            🔑 {pass.tempPassword}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-slate-900 text-amber-300 font-mono font-black text-xs flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatCountdownMMSS(remMs)}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-700 mt-1">{pass.agencyNote}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyAndWhatsApp(pass, pass.tempPassword, false)}
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        title="Salin Info & Hantar WhatsApp"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedId === pass.uid ? 'Disalin!' : '📋 Salin Info'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={revokingUid === pass.uid}
                        onClick={() => handleRevokeImmediately(pass)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] flex items-center gap-1 shadow-sm cursor-pointer disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>🚫 Tamatkan Serta-Merta</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recently Expired / Revoked Passes */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-black uppercase text-slate-600 flex items-center gap-2">
              <Eye className="w-3.5 h-3.5 text-slate-400" />
              <span>Rekod Pas Tamat Tempoh / Dibatalkan ({expiredPasses.length})</span>
            </h4>
            <span className="text-[11px] font-bold text-slate-400">Log Audit Akses</span>
          </div>

          {expiredPasses.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400 font-medium bg-slate-50 rounded-xl border border-dashed border-slate-200">
              Tiada rekod pas pelawat yang telah tamat tempoh.
            </div>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {expiredPasses.map((pass) => {
                const expMs = parseFirestoreTimestampMs(pass.expiresAt);
                const expStr = expMs
                  ? new Date(expMs).toLocaleString('ms-MY', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '-';
                return (
                  <div
                    key={pass.uid}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-500 line-through">
                          {pass.visitorCode}
                        </span>
                        <span className="text-slate-700 font-bold truncate max-w-[180px]">
                          {pass.agencyNote}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 block">
                        Tamat pada: {expStr}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black uppercase shrink-0">
                      Tamat Tempoh
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
