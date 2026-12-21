import React from 'react';
import {
  CartaOrganisasiDataModel,
  CartaOrgRoleNode,
} from '../../utils/cartaOrganisasiHelper';
import { CartaOfficialHeader } from './CartaOfficialHeader';

interface CommitteeChartProps {
  data: CartaOrganisasiDataModel;
  schoolLogo?: string;
}

const RoleItemBox: React.FC<{
  node: CartaOrgRoleNode;
  accentColor: string;
  bgTint: string;
}> = ({ node, accentColor, bgTint }) => (
  <div className="bg-white border border-slate-300 rounded-lg overflow-hidden shadow-xs break-inside-avoid">
    <div
      className="px-2.5 py-1 text-[9.5px] font-black uppercase tracking-tight border-b border-slate-200 leading-snug"
      style={{ backgroundColor: bgTint, color: accentColor }}
    >
      {node.shortTitle}
    </div>
    {node.holderName && (
      <div className="px-2.5 py-1.5 text-[11px] font-bold text-slate-950 uppercase leading-snug">
        {node.holderName}
      </div>
    )}
    {node.coAdvisors && node.coAdvisors.length > 0 && (
      <div className="px-2.5 py-1 bg-slate-50/90 border-t border-slate-200 text-[9px] text-slate-700 leading-snug">
        <span className="font-bold">Guru Penasihat Bersama:</span> {node.coAdvisors.join(', ')}
      </div>
    )}
    {node.ahliNames.length > 0 && (
      <div className="px-2.5 py-1 bg-slate-50 border-t border-slate-200 text-[9px] text-slate-700 leading-snug">
        <span className="font-bold">AJK:</span> {node.ahliNames.join(', ')}
      </div>
    )}
  </div>
);

/* ============================================================================
 * TAB 3: CARTA JAWATANKUASA KURIKULUM (DEEP BLUE & TEAL)
 * ============================================================================ */
export const CartaKurikulumView: React.FC<CommitteeChartProps> = ({
  data,
  schoolLogo,
}) => {
  const { leadership, kurikulum } = data;

  const modules = [
    {
      key: 'pentaksiran',
      title: 'PENTAKSIRAN & PEPERIKSAAN',
      subtitle: 'UASA · PBD 4P · PKL',
      items: kurikulum.pentaksiran,
      accent: '#1e3a8a',
      tint: '#eff6ff',
    },
    {
      key: 'jadual',
      title: 'JADUAL WAKTU & RELIEF / PDPC',
      subtitle: 'MMI · Pencerapan · PLC · MBMMBI',
      items: kurikulum.jadualDanPdpc,
      accent: '#0f766e',
      tint: '#f0fdfa',
    },
    {
      key: 'pss',
      title: 'PUSAT SUMBER SEKOLAH & NILAM',
      subtitle: 'GPM · Perpustakaan · AINS/NILAM',
      items: kurikulum.pssNilam,
      accent: '#1d4ed8',
      tint: '#eff6ff',
    },
    {
      key: 'pemulihan',
      title: 'PEMULIHAN & INTERVENSI',
      subtitle: 'Pemulihan Khas · PitS · PLaN · Transisi T1',
      items: kurikulum.pemulihanIntervensi,
      accent: '#0d9488',
      tint: '#f0fdfa',
    },
  ].filter((m) => m.items.length > 0);

  return (
    <div className="bg-white text-slate-900 p-6 sm:p-7 rounded-2xl border border-slate-200 shadow-sm min-w-[960px]">
      <CartaOfficialHeader
        chartTitle="CARTA ORGANISASI JAWATANKUASA KURIKULUM SEKOLAH"
        schoolName={data.schoolName}
        schoolCode={data.schoolCode}
        academicYear={data.academicYear}
        schoolLogo={schoolLogo}
        accentColor="#1e3a8a"
        variant="modern"
      />

      <div className="flex flex-col items-center">
        {/* PENGERUSI: GURU BESAR */}
        <div className="w-72 bg-[#1e3a8a] text-white rounded-xl px-4 py-2.5 text-center shadow-md border-2 border-[#0d9488]">
          <div className="text-[9.5px] font-black uppercase tracking-widest text-teal-200">
            PENGERUSI ({leadership.gb.shortTitle})
          </div>
          <div className="text-xs sm:text-sm font-black uppercase mt-0.5">
            {leadership.gb.isAssigned ? leadership.gb.name : 'GURU BESAR'}
          </div>
        </div>

        <div className="w-0.5 h-4 bg-[#1e3a8a]" />

        {/* TIMBALAN PENGERUSI: PK PENTADBIRAN */}
        <div className="w-72 bg-[#0f766e] text-white rounded-xl px-4 py-2.5 text-center shadow-md">
          <div className="text-[9.5px] font-black uppercase tracking-widest text-teal-100">
            TIMBALAN PENGERUSI ({leadership.pkp.shortTitle})
          </div>
          <div className="text-xs sm:text-sm font-black uppercase mt-0.5">
            {leadership.pkp.isAssigned ? leadership.pkp.name : 'PK PENTADBIRAN'}
          </div>
        </div>

        {/* SETIAUSAHA KURIKULUM (Only if filled) */}
        {kurikulum.suKurikulum.length > 0 && (
          <>
            <div className="w-0.5 h-4 bg-[#0d9488]" />
            <div className="flex flex-wrap justify-center gap-3">
              {kurikulum.suKurikulum.map((su) => (
                <div
                  key={su.id}
                  className="w-72 bg-white border-2 border-[#1e3a8a] rounded-xl px-4 py-2 text-center shadow-sm"
                >
                  <div className="text-[9.5px] font-black uppercase tracking-wider text-[#1e3a8a]">
                    {su.shortTitle}
                  </div>
                  <div className="text-xs font-black text-slate-950 uppercase mt-0.5">
                    {su.holderName}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Sub-grid Modules (Sparse) */}
        {modules.length > 0 && (
          <>
            <div className="w-0.5 h-5 bg-[#0d9488]" />
            <div
              className={`w-full grid gap-4 ${
                modules.length === 1
                  ? 'grid-cols-1 max-w-md'
                  : modules.length === 2
                  ? 'grid-cols-2'
                  : modules.length === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-2 lg:grid-cols-4'
              }`}
            >
              {modules.map((mod) => (
                <div
                  key={mod.key}
                  className="bg-slate-50 border-2 rounded-xl overflow-hidden shadow-xs flex flex-col"
                  style={{ borderColor: mod.accent }}
                >
                  <div
                    className="px-3 py-2 text-white text-center"
                    style={{ backgroundColor: mod.accent }}
                  >
                    <div className="text-[10px] font-black uppercase tracking-wide leading-tight">
                      {mod.title}
                    </div>
                    <div className="text-[8.5px] text-white/80 font-medium mt-0.5">
                      {mod.subtitle}
                    </div>
                  </div>
                  <div className="p-2.5 space-y-2 flex-1">
                    {mod.items.map((node) => (
                      <RoleItemBox
                        key={node.id}
                        node={node}
                        accentColor={mod.accent}
                        bgTint={mod.tint}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Bottom Full-Width Container: KETUA PANITIA MATA PELAJARAN (Sparse) */}
        {kurikulum.ketuaPanitia.length > 0 && (
          <div className="w-full mt-5 bg-gradient-to-b from-blue-50/70 to-teal-50/40 border-2 border-[#1e3a8a] rounded-xl overflow-hidden shadow-xs">
            <div className="bg-gradient-to-r from-[#1e3a8a] to-[#0f766e] text-white px-4 py-2 flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider">
                KETUA PANITIA MATA PELAJARAN
              </span>
              <span className="text-[10px] font-bold text-teal-100">
                {kurikulum.ketuaPanitia.length} Panitia Dilantik
              </span>
            </div>
            <div className="p-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {kurikulum.ketuaPanitia.map((kp) => (
                <div
                  key={kp.id}
                  className="bg-white border border-blue-200 rounded-lg overflow-hidden shadow-2xs flex flex-col justify-between"
                >
                  <div className="bg-blue-950/5 px-2.5 py-1 border-b border-blue-100 flex items-center justify-between gap-1">
                    <span className="text-[9px] font-black uppercase text-[#1e3a8a] leading-tight">
                      {kp.subjectTitle}
                    </span>
                    <span className="text-[8.5px] font-mono font-black text-[#0f766e] shrink-0">
                      {kp.subjectCode}
                    </span>
                  </div>
                  <div className="px-2.5 py-2 text-[10.5px] font-extrabold text-slate-950 uppercase leading-snug">
                    {kp.holderName}
                  </div>
                  {kp.ahliNames.length > 0 && (
                    <div className="px-2.5 py-1 bg-slate-50 border-t border-slate-100 text-[8.5px] text-slate-600 leading-tight">
                      AJK: {kp.ahliNames.join(', ')}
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

/* ============================================================================
 * TAB 4: CARTA JAWATANKUASA HEM (EMERALD GREEN & GOLD)
 * ============================================================================ */
export const CartaHemView: React.FC<CommitteeChartProps> = ({
  data,
  schoolLogo,
}) => {
  const { leadership, hem } = data;
  const hasSuHem = hem.suHem.length > 0;

  const columns = [
    {
      key: 'disiplin',
      title: '1. DISIPLIN & PENGAWAS',
      items: hem.disiplinPengawas,
      accent: '#065f46',
      tint: '#ecfdf5',
    },
    {
      key: 'bimbingan',
      title: '2. BIMBINGAN, KAUNSELING & GURU PENYAYANG',
      items: hem.bimbinganKaunseling,
      accent: '#047857',
      tint: '#ecfdf5',
    },
    {
      key: '3k',
      title: '3. PENGURUSAN 3K & APDM',
      items: hem.pengurusan3K,
      accent: '#0f766e',
      tint: '#f0fdfa',
    },
    {
      key: 'bantuan',
      title: '4. BANTUAN & KEBAJIKAN MURID',
      items: hem.bantuanKebajikan,
      accent: '#b45309',
      tint: '#fffbeb',
    },
  ].filter((c) => c.items.length > 0);

  const hasGuruKelas = hem.guruKelas.length > 0;
  const totalCols = columns.length + (hasGuruKelas ? 1 : 0);

  return (
    <div className="bg-white text-slate-900 p-6 sm:p-7 rounded-2xl border border-slate-200 shadow-sm min-w-[980px]">
      <CartaOfficialHeader
        chartTitle="CARTA ORGANISASI JAWATANKUASA HAL EHWAL MURID (HEM)"
        schoolName={data.schoolName}
        schoolCode={data.schoolCode}
        academicYear={data.academicYear}
        schoolLogo={schoolLogo}
        accentColor="#065f46"
        variant="modern"
      />

      <div className="flex flex-col items-center">
        {/* PENGERUSI: GURU BESAR */}
        <div className="w-72 bg-[#065f46] text-white rounded-xl px-4 py-2.5 text-center shadow-md border-2 border-amber-400">
          <div className="text-[9.5px] font-black uppercase tracking-widest text-amber-300">
            PENGERUSI ({leadership.gb.shortTitle})
          </div>
          <div className="text-xs sm:text-sm font-black uppercase mt-0.5">
            {leadership.gb.isAssigned ? leadership.gb.name : 'GURU BESAR'}
          </div>
        </div>

        <div className="w-0.5 h-4 bg-[#065f46]" />

        {/* TIMBALAN PENGERUSI (PK HEM) <---horizontal---> SETIAUSAHA HEM */}
        <div className="w-full max-w-4xl grid grid-cols-3 items-center">
          <div />

          <div className="flex justify-center">
            <div className="w-72 bg-[#047857] text-white rounded-xl px-4 py-2.5 text-center shadow-md border border-amber-300">
              <div className="text-[9.5px] font-black uppercase tracking-widest text-amber-200">
                TIMBALAN PENGERUSI ({leadership.pkhem.shortTitle})
              </div>
              <div className="text-xs sm:text-sm font-black uppercase mt-0.5">
                {leadership.pkhem.isAssigned ? leadership.pkhem.name : 'PK HEM'}
              </div>
            </div>
          </div>

          {/* Horizontal right connector to SETIAUSAHA HEM */}
          <div className="flex items-center justify-start">
            {hasSuHem && (
              <>
                <div className="w-8 h-0.5 bg-[#065f46] shrink-0" />
                <div className="flex-1 space-y-1.5">
                  {hem.suHem.map((su) => (
                    <div
                      key={su.id}
                      className="bg-amber-50 border-2 border-amber-500 rounded-xl px-3 py-2 text-center shadow-xs"
                    >
                      <div className="text-[9px] font-black uppercase tracking-wider text-amber-800">
                        {su.shortTitle}
                      </div>
                      <div className="text-xs font-black text-slate-950 uppercase mt-0.5">
                        {su.holderName}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Vertical Stem & 5 Columns */}
        {totalCols > 0 && (
          <>
            <div className="w-0.5 h-5 bg-[#065f46]" />
            <div
              className={`w-full grid gap-3.5 items-start ${
                totalCols === 1
                  ? 'grid-cols-1 max-w-md'
                  : totalCols === 2
                  ? 'grid-cols-2'
                  : totalCols === 3
                  ? 'grid-cols-3'
                  : totalCols === 4
                  ? 'grid-cols-4'
                  : 'grid-cols-5'
              }`}
            >
              {columns.map((col) => (
                <div
                  key={col.key}
                  className="bg-slate-50 border-2 rounded-xl overflow-hidden shadow-xs flex flex-col"
                  style={{ borderColor: col.accent }}
                >
                  <div
                    className="px-2.5 py-2 text-white text-center"
                    style={{ backgroundColor: col.accent }}
                  >
                    <div className="text-[9.5px] font-black uppercase tracking-wide leading-tight">
                      {col.title}
                    </div>
                  </div>
                  <div className="p-2.5 space-y-2 flex-1">
                    {col.items.map((node) => (
                      <RoleItemBox
                        key={node.id}
                        node={node}
                        accentColor={col.accent}
                        bgTint={col.tint}
                      />
                    ))}
                  </div>
                </div>
              ))}

              {/* Column 5: GURU KELAS TAHUN 1 - 6 (Ordered Tahun 1 -> Tahun 6, strictly sparse) */}
              {hasGuruKelas && (
                <div className="bg-amber-50/50 border-2 border-[#b45309] rounded-xl overflow-hidden shadow-xs flex flex-col">
                  <div className="bg-gradient-to-r from-[#065f46] to-[#b45309] px-2.5 py-2 text-white text-center">
                    <div className="text-[9.5px] font-black uppercase tracking-wide leading-tight">
                      5. GURU KELAS TAHUN 1 – 6
                    </div>
                  </div>
                  <div className="p-2.5 space-y-1.5">
                    {hem.guruKelas.map((gk) => (
                      <div
                        key={gk.yearLevel}
                        className="bg-white border border-amber-300 rounded-lg overflow-hidden shadow-2xs"
                      >
                        <div className="bg-amber-100/80 text-amber-900 px-2 py-0.5 text-[9px] font-black uppercase border-b border-amber-200">
                          GURU KELAS {gk.classLabel.toUpperCase()}
                        </div>
                        <div className="px-2 py-1.5 text-[10.5px] font-bold text-slate-950 uppercase leading-snug">
                          {gk.teacherName}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * TAB 5: CARTA JAWATANKUASA KOKURIKULUM (ROYAL PURPLE & ORANGE)
 * ============================================================================ */
export const CartaKokurikulumView: React.FC<CommitteeChartProps> = ({
  data,
  schoolLogo,
}) => {
  const { leadership, kokurikulum } = data;
  const hasSuKoko = kokurikulum.suKokurikulum.length > 0;
  const hasSuSukan = kokurikulum.suSukan.length > 0;
  const hasSecretaries = hasSuKoko || hasSuSukan;

  const columns = [
    {
      key: 'uniform',
      title: 'UNIT BADAN BERUNIFORM',
      items: kokurikulum.badanBeruniform,
      accent: '#5b21b6',
      tint: '#f5f3ff',
    },
    {
      key: 'kelab',
      title: 'KELAB & PERSATUAN',
      items: kokurikulum.kelabPersatuan,
      accent: '#6d28d9',
      tint: '#f5f3ff',
    },
    {
      key: 'sukan',
      title: 'SUKAN & PERMAINAN (1M1S)',
      items: kokurikulum.sukanPermainan,
      accent: '#ea580c',
      tint: '#fff7ed',
    },
    {
      key: 'koakademik',
      title: 'KECEMERLANGAN KOAKADEMIK',
      items: kokurikulum.koakademik,
      accent: '#7c3aed',
      tint: '#f5f3ff',
    },
    {
      key: 'rimup',
      title: 'RIMUP & PERPADUAN',
      items: kokurikulum.rimupPerpaduan,
      accent: '#c2410c',
      tint: '#fff7ed',
    },
  ].filter((c) => c.items.length > 0);

  return (
    <div className="bg-white text-slate-900 p-6 sm:p-7 rounded-2xl border border-slate-200 shadow-sm min-w-[980px]">
      <CartaOfficialHeader
        chartTitle="CARTA ORGANISASI JAWATANKUASA KOKURIKULUM SEKOLAH"
        schoolName={data.schoolName}
        schoolCode={data.schoolCode}
        academicYear={data.academicYear}
        schoolLogo={schoolLogo}
        accentColor="#5b21b6"
        variant="modern"
      />

      <div className="flex flex-col items-center">
        {/* PENGERUSI: GURU BESAR */}
        <div className="w-72 bg-[#5b21b6] text-white rounded-xl px-4 py-2.5 text-center shadow-md border-2 border-orange-400">
          <div className="text-[9.5px] font-black uppercase tracking-widest text-orange-200">
            PENGERUSI ({leadership.gb.shortTitle})
          </div>
          <div className="text-xs sm:text-sm font-black uppercase mt-0.5">
            {leadership.gb.isAssigned ? leadership.gb.name : 'GURU BESAR'}
          </div>
        </div>

        <div className="w-0.5 h-4 bg-[#5b21b6]" />

        {/* TIMBALAN PENGERUSI: PK KOKURIKULUM */}
        <div className="w-72 bg-[#7c3aed] text-white rounded-xl px-4 py-2.5 text-center shadow-md border border-orange-300">
          <div className="text-[9.5px] font-black uppercase tracking-widest text-orange-100">
            TIMBALAN PENGERUSI ({leadership.pkkk.shortTitle})
          </div>
          <div className="text-xs sm:text-sm font-black uppercase mt-0.5">
            {leadership.pkkk.isAssigned ? leadership.pkkk.name : 'PK KOKURIKULUM'}
          </div>
        </div>

        {/* SETIAUSAHA KOKURIKULUM & SETIAUSAHA SUKAN SIDE BY SIDE (SPARSE) */}
        {hasSecretaries && (
          <>
            <div className="w-0.5 h-4 bg-[#5b21b6]" />
            {hasSuKoko && hasSuSukan && (
              <div className="w-full max-w-2xl grid grid-cols-2">
                <div className="relative h-4">
                  <div className="absolute right-0 top-0 w-1/2 h-0.5 bg-[#5b21b6]" />
                  <div className="absolute left-1/2 top-0 w-0.5 h-4 bg-[#5b21b6] -translate-x-1/2" />
                </div>
                <div className="relative h-4">
                  <div className="absolute left-0 top-0 w-1/2 h-0.5 bg-[#5b21b6]" />
                  <div className="absolute left-1/2 top-0 w-0.5 h-4 bg-[#5b21b6] -translate-x-1/2" />
                </div>
              </div>
            )}

            <div
              className={`w-full max-w-2xl grid gap-4 ${
                hasSuKoko && hasSuSukan ? 'grid-cols-2' : 'grid-cols-1 max-w-sm'
              }`}
            >
              {hasSuKoko && (
                <div className="space-y-1.5">
                  {kokurikulum.suKokurikulum.map((su) => (
                    <div
                      key={su.id}
                      className="bg-purple-50 border-2 border-[#5b21b6] rounded-xl px-3.5 py-2 text-center shadow-xs"
                    >
                      <div className="text-[9px] font-black uppercase tracking-wider text-[#5b21b6]">
                        {su.shortTitle}
                      </div>
                      <div className="text-xs font-black text-slate-950 uppercase mt-0.5">
                        {su.holderName}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {hasSuSukan && (
                <div className="space-y-1.5">
                  {kokurikulum.suSukan.map((su) => (
                    <div
                      key={su.id}
                      className="bg-orange-50 border-2 border-[#ea580c] rounded-xl px-3.5 py-2 text-center shadow-xs"
                    >
                      <div className="text-[9px] font-black uppercase tracking-wider text-[#c2410c]">
                        {su.shortTitle}
                      </div>
                      <div className="text-xs font-black text-slate-950 uppercase mt-0.5">
                        {su.holderName}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* 5 Vertical Column Cards below (Sparse) */}
        {columns.length > 0 && (
          <>
            <div className="w-0.5 h-5 bg-[#ea580c]" />
            <div
              className={`w-full grid gap-3.5 items-start ${
                columns.length === 1
                  ? 'grid-cols-1 max-w-md'
                  : columns.length === 2
                  ? 'grid-cols-2'
                  : columns.length === 3
                  ? 'grid-cols-3'
                  : columns.length === 4
                  ? 'grid-cols-4'
                  : 'grid-cols-5'
              }`}
            >
              {columns.map((col) => (
                <div
                  key={col.key}
                  className="bg-slate-50 border-2 rounded-xl overflow-hidden shadow-xs flex flex-col"
                  style={{ borderColor: col.accent }}
                >
                  <div
                    className="px-2.5 py-2 text-white text-center"
                    style={{ backgroundColor: col.accent }}
                  >
                    <div className="text-[9.5px] font-black uppercase tracking-wide leading-tight">
                      {col.title}
                    </div>
                  </div>
                  <div className="p-2.5 space-y-2 flex-1">
                    {col.items.map((node) => (
                      <RoleItemBox
                        key={node.id}
                        node={node}
                        accentColor={col.accent}
                        bgTint={col.tint}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
