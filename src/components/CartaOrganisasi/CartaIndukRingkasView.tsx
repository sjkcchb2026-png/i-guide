import React from 'react';
import { CartaOrganisasiDataModel, CartaOrgRoleNode } from '../../utils/cartaOrganisasiHelper';
import { CartaOfficialHeader } from './CartaOfficialHeader';

interface CartaIndukRingkasViewProps {
  data: CartaOrganisasiDataModel;
  schoolLogo?: string;
}

export const CartaIndukRingkasView: React.FC<CartaIndukRingkasViewProps> = ({
  data,
  schoolLogo,
}) => {
  const { leadership, pentadbiran, kurikulum, hem, kokurikulum, akpStaff } = data;

  // Layer 3 Core Secretaries: SU Pengurusan, SU SKPM, Penyelaras ICT & DELIMa
  const coreSecretaries: { label: string; node: CartaOrgRoleNode }[] = [];
  if (pentadbiran.suPengurusan[0]) {
    coreSecretaries.push({ label: 'SETIAUSAHA PENGURUSAN', node: pentadbiran.suPengurusan[0] });
  }
  if (pentadbiran.suSkpm[0]) {
    coreSecretaries.push({ label: 'SETIAUSAHA SKPM', node: pentadbiran.suSkpm[0] });
  }
  if (pentadbiran.penyelarasIct[0]) {
    coreSecretaries.push({ label: 'PENYELARAS ICT & DELIMa', node: pentadbiran.penyelarasIct[0] });
  }

  const pillarConfigs = [
    {
      key: 'PKP',
      leader: leadership.pkp,
      subtitle: 'Pentadbiran & Kurikulum',
      borderColor: '#1d4ed8',
      headerBg: '#1e3a8a',
      accentText: '#1e40af',
      secretary: kurikulum.suKurikulum[0]
        ? { title: 'SU Kurikulum', name: kurikulum.suKurikulum[0].holderName }
        : null,
    },
    {
      key: 'PKHEM',
      leader: leadership.pkhem,
      subtitle: 'Hal Ehwal Murid (HEM)',
      borderColor: '#047857',
      headerBg: '#065f46',
      accentText: '#065f46',
      secretary: hem.suHem[0]
        ? { title: 'SU HEM', name: hem.suHem[0].holderName }
        : null,
    },
    {
      key: 'PKKK',
      leader: leadership.pkkk,
      subtitle: 'Kokurikulum & Sukan',
      borderColor: '#6d28d9',
      headerBg: '#5b21b6',
      accentText: '#5b21b6',
      secretary: kokurikulum.suKokurikulum[0]
        ? { title: 'SU Kokurikulum', name: kokurikulum.suKokurikulum[0].holderName }
        : null,
    },
  ];

  const hasLayer3 = coreSecretaries.length > 0;
  const hasAkp = akpStaff.length > 0;

  return (
    <div className="bg-white text-slate-900 p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm min-w-[920px]">
      <CartaOfficialHeader
        chartTitle="CARTA ORGANISASI INDUK SEKOLAH (RINGKAS)"
        schoolName={data.schoolName}
        schoolCode={data.schoolCode}
        academicYear={data.academicYear}
        schoolLogo={schoolLogo}
        accentColor="#0f294d"
        variant="modern"
      />

      <div className="flex flex-col items-center pt-2 pb-2">
        {/* ================= LAYER 1: EXTERNAL LPS & PIBKS <---dashed---> GURU BESAR ================= */}
        <div className="w-full grid grid-cols-3 items-center gap-0 max-w-4xl">
          {/* Left: External Body (LPS & PIBKS) */}
          <div className="flex items-center justify-end">
            <div className="w-60 bg-amber-50 border-2 border-dashed border-amber-600 rounded-xl px-4 py-3 text-center shadow-sm">
              <div className="text-[9px] font-bold uppercase tracking-widest text-amber-700 mb-0.5">
                PIHAK LUAR / PEMEGANG TARUH
              </div>
              <div className="text-xs font-black text-slate-900 uppercase leading-snug">
                {data.externalBodyLabel}
              </div>
            </div>
            {/* Horizontal dashed connector to center */}
            <div className="w-10 border-t-2 border-dashed border-amber-600 shrink-0" />
          </div>

          {/* Center: GURU BESAR */}
          <div className="flex justify-center relative">
            <div className="w-68 bg-gradient-to-br from-[#0f294d] to-[#1e3a8a] text-white rounded-2xl px-5 py-3.5 text-center shadow-lg border-2 border-amber-400">
              <div className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                {leadership.gb.roleTitle}
              </div>
              <div className="text-sm font-black uppercase tracking-wide mt-1 leading-snug">
                {leadership.gb.isAssigned ? leadership.gb.name : 'JAWATAN UTAMA'}
              </div>
              {leadership.gb.grade && (
                <div className="text-[10px] font-semibold text-blue-200 mt-0.5">
                  Gred {leadership.gb.grade}
                </div>
              )}
            </div>
          </div>

          {/* Right spacer for perfect center symmetry */}
          <div />
        </div>

        {/* Vertical Trunk Down from Guru Besar */}
        <div className="w-0.5 h-6 bg-[#0f294d]" />

        {/* Horizontal Crossbar across 3 Pillars */}
        <div className="w-full max-w-4xl grid grid-cols-3">
          <div className="relative h-5">
            <div className="absolute right-0 top-0 w-1/2 h-0.5 bg-[#0f294d]" />
            <div className="absolute left-1/2 top-0 w-0.5 h-5 bg-[#0f294d] -translate-x-1/2" />
          </div>
          <div className="relative h-5">
            <div className="w-full h-0.5 bg-[#0f294d]" />
            <div className="absolute left-1/2 top-0 w-0.5 h-5 bg-[#0f294d] -translate-x-1/2" />
          </div>
          <div className="relative h-5">
            <div className="absolute left-0 top-0 w-1/2 h-0.5 bg-[#0f294d]" />
            <div className="absolute left-1/2 top-0 w-0.5 h-5 bg-[#0f294d] -translate-x-1/2" />
          </div>
        </div>

        {/* ================= LAYER 2: 3 PILLARS (PKP / PK HEM / PK KK) ================= */}
        <div className="w-full max-w-4xl grid grid-cols-3 gap-5">
          {pillarConfigs.map((col) => (
            <div key={col.key} className="flex flex-col items-center">
              <div
                className="w-full bg-white rounded-2xl overflow-hidden shadow-md border-2"
                style={{ borderColor: col.borderColor }}
              >
                <div
                  className="px-3 py-2 text-center text-white"
                  style={{ backgroundColor: col.headerBg }}
                >
                  <div className="text-[10px] font-black uppercase tracking-wider leading-tight">
                    {col.leader.roleTitle}
                  </div>
                  <div className="text-[9px] text-white/80 font-medium mt-0.5">
                    {col.subtitle}
                  </div>
                </div>
                <div className="px-3 py-3 text-center bg-white">
                  <div className="text-xs sm:text-sm font-black text-slate-900 uppercase leading-snug">
                    {col.leader.isAssigned ? col.leader.name : col.leader.shortTitle}
                  </div>
                  {col.leader.grade && (
                    <div className="text-[10px] text-slate-500 font-semibold mt-0.5">
                      Gred {col.leader.grade}
                    </div>
                  )}
                </div>
              </div>

              {/* Pillar Secretary if filled */}
              {col.secretary && (
                <>
                  <div className="w-0.5 h-4 bg-slate-400" />
                  <div className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-center shadow-sm">
                    <div
                      className="text-[9px] font-black uppercase tracking-wider"
                      style={{ color: col.accentText }}
                    >
                      {col.secretary.title}
                    </div>
                    <div className="text-xs font-bold text-slate-900 uppercase mt-0.5">
                      {col.secretary.name}
                    </div>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        {/* ================= LAYER 3: TERAS PENGURUSAN & SEKRETARIAT (SPARSE) ================= */}
        {hasLayer3 && (
          <div className="w-full max-w-4xl mt-5 pt-4 border-t border-slate-200">
            <div className="text-center mb-3">
              <span className="text-[10px] font-black uppercase tracking-widest text-[#0f294d] bg-amber-100 border border-amber-300 px-3 py-1 rounded-md">
                SEKRETARIAT &amp; PENYELARAS TERAS PENTADBIRAN
              </span>
            </div>
            <div
              className={`grid gap-4 ${
                coreSecretaries.length === 1
                  ? 'grid-cols-1 max-w-xs mx-auto'
                  : coreSecretaries.length === 2
                  ? 'grid-cols-2 max-w-2xl mx-auto'
                  : 'grid-cols-3'
              }`}
            >
              {coreSecretaries.map((sec) => (
                <div
                  key={sec.node.id}
                  className="bg-gradient-to-b from-slate-50 to-white border border-blue-200 rounded-xl px-4 py-3 text-center shadow-sm"
                >
                  <div className="text-[9.5px] font-black uppercase tracking-wider text-blue-900">
                    {sec.label}
                  </div>
                  <div className="text-xs font-extrabold text-slate-900 uppercase mt-1 leading-snug">
                    {sec.node.holderName}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= LAYER 4: ANGGOTA KUMPULAN PELAKSANA (AKP) BAR (SPARSE) ================= */}
        {hasAkp && (
          <div className="w-full max-w-4xl mt-5 bg-[#0f294d]/5 border-2 border-[#0f294d]/25 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-black uppercase tracking-widest text-[#0f294d]">
                ANGGOTA KUMPULAN PELAKSANA (AKP) — PELAKSANAAN OPERASI SEKOLAH
              </span>
              <span className="text-[10px] font-bold text-slate-500">
                {akpStaff.length} Staf Sokongan
              </span>
            </div>
            <div
              className={`grid gap-3 ${
                akpStaff.length === 1
                  ? 'grid-cols-1 max-w-xs'
                  : akpStaff.length === 2
                  ? 'grid-cols-2'
                  : akpStaff.length === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-2 sm:grid-cols-4'
              }`}
            >
              {akpStaff.map((staff) => (
                <div
                  key={staff.id}
                  className="bg-white border border-amber-400/70 rounded-xl px-3 py-2.5 text-center shadow-sm"
                >
                  <div className="text-[9px] font-black uppercase tracking-wider text-amber-700">
                    {staff.roleLabel}
                  </div>
                  <div className="text-xs font-extrabold text-slate-900 uppercase mt-1 leading-snug">
                    {staff.name}
                  </div>
                  {staff.grade && (
                    <div className="text-[9.5px] text-slate-500 font-medium mt-0.5">
                      Gred {staff.grade}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CartaIndukRingkasView;
