import React from 'react';
import {
  CartaOrganisasiDataModel,
  CartaOrgRoleNode,
} from '../../utils/cartaOrganisasiHelper';
import { CartaOfficialHeader } from './CartaOfficialHeader';

interface CartaIndukLengkapViewProps {
  data: CartaOrganisasiDataModel;
  schoolLogo?: string;
}

const ClassicBox: React.FC<{
  role: string;
  name: string;
  coAdvisors?: string[];
  accentBg?: string;
  accentText?: string;
}> = ({ role, name, coAdvisors, accentBg = '#f1f5f9', accentText = '#0f172a' }) => (
  <div className="w-full bg-white border border-slate-900 text-center leading-tight break-inside-avoid">
    <div
      className="px-1.5 py-0.5 text-[8.5px] font-black uppercase tracking-tight border-b border-slate-900"
      style={{ backgroundColor: accentBg, color: accentText }}
    >
      {role}
    </div>
    {name && (
      <div className="px-1.5 py-1 text-[9.5px] font-bold text-slate-950 uppercase leading-snug">
        {name}
      </div>
    )}
    {coAdvisors && coAdvisors.length > 0 && (
      <div className="px-1.5 py-0.5 border-t border-slate-300 bg-slate-50 text-[7.5px] text-slate-700 leading-snug">
        <span className="font-bold">Penasihat Bersama:</span> {coAdvisors.join(', ')}
      </div>
    )}
  </div>
);

export const CartaIndukLengkapView: React.FC<CartaIndukLengkapViewProps> = ({
  data,
  schoolLogo,
}) => {
  const { leadership, pentadbiran, kurikulum, hem, kokurikulum, akpStaff } = data;

  // Build ordered Pentadbiran 1A boxes (only filled)
  const admin1ABoxes: { id: string; role: string; name: string; coAdvisors?: string[] }[] = [];
  const pushNodes = (
    target: { id: string; role: string; name: string; coAdvisors?: string[] }[],
    nodes: CartaOrgRoleNode[],
    labelOverride?: string
  ) => {
    nodes.forEach((n) => {
      target.push({
        id: n.id,
        role: labelOverride || n.shortTitle,
        name: n.holderName,
        ...(n.coAdvisors && n.coAdvisors.length > 0 ? { coAdvisors: n.coAdvisors } : {}),
      });
    });
  };

  pushNodes(admin1ABoxes, pentadbiran.suPengurusan);
  pushNodes(admin1ABoxes, pentadbiran.suSkpm);
  pushNodes(admin1ABoxes, pentadbiran.guruData);
  pushNodes(admin1ABoxes, pentadbiran.pegawaiAset);
  pushNodes(admin1ABoxes, pentadbiran.suKewangan);
  pushNodes(admin1ABoxes, pentadbiran.penyelarasIct);
  pushNodes(admin1ABoxes, pentadbiran.penyelarasLdp);
  pushNodes(admin1ABoxes, pentadbiran.otherAdmin);
  akpStaff.forEach((a) => {
    admin1ABoxes.push({
      id: `akp_${a.id}`,
      role: a.roleLabel,
      name: a.name,
    });
  });

  // Build ordered Kurikulum 1B boxes (only filled)
  const kurikulum1BBoxes: { id: string; role: string; name: string }[] = [];
  pushNodes(kurikulum1BBoxes, kurikulum.suKurikulum);
  pushNodes(kurikulum1BBoxes, kurikulum.pentaksiran);
  pushNodes(kurikulum1BBoxes, kurikulum.jadualDanPdpc);
  pushNodes(
    kurikulum1BBoxes,
    kurikulum.pssNilam.filter((n) => !n.id.startsWith('cross_'))
  );
  pushNodes(kurikulum1BBoxes, kurikulum.pemulihanIntervensi);
  kurikulum.ketuaPanitia.forEach((kp) => {
    kurikulum1BBoxes.push({
      id: kp.id,
      role: `KETUA PANITIA ${kp.subjectTitle.toUpperCase()}`,
      name: kp.holderName,
    });
  });

  // Build ordered HEM boxes (only filled)
  const hemBoxes: { id: string; role: string; name: string }[] = [];
  pushNodes(hemBoxes, hem.suHem);
  pushNodes(hemBoxes, hem.disiplinPengawas);
  pushNodes(hemBoxes, hem.bimbinganKaunseling);
  pushNodes(hemBoxes, hem.pengurusan3K);
  pushNodes(hemBoxes, hem.bantuanKebajikan);

  // Build ordered Kokurikulum boxes (only filled)
  const kokoBoxes: { id: string; role: string; name: string; coAdvisors?: string[] }[] = [];
  pushNodes(kokoBoxes, kokurikulum.suKokurikulum);
  pushNodes(kokoBoxes, kokurikulum.suSukan);
  pushNodes(kokoBoxes, kokurikulum.badanBeruniform);
  pushNodes(kokoBoxes, kokurikulum.kelabPersatuan);
  pushNodes(kokoBoxes, kokurikulum.sukanPermainan);
  pushNodes(kokoBoxes, kokurikulum.koakademik);
  pushNodes(
    kokoBoxes,
    kokurikulum.rimupPerpaduan.filter((n) => !n.id.startsWith('cross_'))
  );

  return (
    <div className="bg-white text-slate-950 p-5 sm:p-6 border border-slate-900 min-w-[1040px]">
      <CartaOfficialHeader
        chartTitle="CARTA ORGANISASI INDUK SEKOLAH (LENGKAP BERKOTAK)"
        schoolName={data.schoolName}
        schoolCode={data.schoolCode}
        academicYear={data.academicYear}
        schoolLogo={schoolLogo}
        variant="classic"
      />

      <div className="flex flex-col items-center">
        {/* ================= TOP ROW: LPS & PIBKS ---dashed--- GURU BESAR ================= */}
        <div className="w-full grid grid-cols-12 items-center">
          <div className="col-span-4 flex items-center justify-end">
            <div className="w-full max-w-[250px] border border-dashed border-slate-900 bg-slate-50 px-2.5 py-2 text-center">
              <div className="text-[8.5px] font-black uppercase tracking-wider text-slate-700">
                PEMEGANG TARUH &amp; KOMUNITI
              </div>
              <div className="text-[10px] font-black text-slate-950 uppercase mt-0.5 leading-snug">
                {data.externalBodyLabel}
              </div>
            </div>
            <div className="w-8 border-t-2 border-dashed border-slate-900 shrink-0" />
          </div>

          <div className="col-span-4 flex justify-center">
            <div className="w-full max-w-[270px] border-2 border-slate-950 bg-white text-center shadow-xs">
              <div className="bg-slate-900 text-white px-3 py-1 text-[9.5px] font-black uppercase tracking-wider">
                {leadership.gb.roleTitle}
              </div>
              <div className="px-3 py-2 text-xs font-black text-slate-950 uppercase">
                {leadership.gb.isAssigned ? leadership.gb.name : 'GURU BESAR'}
              </div>
            </div>
          </div>

          <div className="col-span-4" />
        </div>

        {/* Vertical Stem from Guru Besar */}
        <div className="w-[1.5px] h-4 bg-slate-950" />

        {/* 3-Pillar Crossbar (PKP sits over Cols 1-2 [span 6], PK HEM over Col 3 [span 3], PK KK over Col 4 [span 3]) */}
        {/* Column centers: PKP at 25%, PK HEM at 62.5%, PK KK at 87.5% */}
        <div className="w-full relative h-4">
          <svg
            viewBox="0 0 1000 40"
            preserveAspectRatio="none"
            className="w-full h-full block"
            aria-hidden="true"
          >
            {/* Main stem at center (500) down to horizontal bar (y=16) */}
            <line x1="500" y1="0" x2="500" y2="16" stroke="#020617" strokeWidth="2.5" />
            {/* Horizontal bar from 250 (PKP center) to 875 (PK KK center) */}
            <line x1="250" y1="16" x2="875" y2="16" stroke="#020617" strokeWidth="2.5" />
            {/* Vertical drops to PKP (250), PK HEM (625), PK KK (875) */}
            <line x1="250" y1="16" x2="250" y2="40" stroke="#020617" strokeWidth="2.5" />
            <line x1="625" y1="16" x2="625" y2="40" stroke="#020617" strokeWidth="2.5" />
            <line x1="875" y1="16" x2="875" y2="40" stroke="#020617" strokeWidth="2.5" />
          </svg>
        </div>

        {/* ================= MAIN 4-COLUMN MATRIX UNDER 3 PILLARS ================= */}
        <div className="w-full grid grid-cols-12 gap-2 items-start">
          {/* -------- PILLAR 1: PK PENTADBIRAN (Spans 6 cols -> splits into 1A & 1B) -------- */}
          <div className="col-span-6 flex flex-col items-center">
            {/* PK PENTADBIRAN BOX */}
            <div className="w-full max-w-[290px] border-2 border-slate-950 bg-white text-center">
              <div className="bg-[#1e3a8a] text-white px-2 py-1 text-[9.5px] font-black uppercase tracking-wider border-b border-slate-950">
                {leadership.pkp.roleTitle}
              </div>
              <div className="px-2 py-1.5 text-[11px] font-black text-slate-950 uppercase">
                {leadership.pkp.isAssigned ? leadership.pkp.name : 'PK PENTADBIRAN'}
              </div>
            </div>

            {/* Split connector from PKP to 1A (left 25%) and 1B (right 75%) */}
            <div className="w-full h-5">
              <svg
                viewBox="0 0 600 40"
                preserveAspectRatio="none"
                className="w-full h-full block"
                aria-hidden="true"
              >
                <line x1="300" y1="0" x2="300" y2="16" stroke="#020617" strokeWidth="2" />
                <line x1="145" y1="16" x2="455" y2="16" stroke="#020617" strokeWidth="2" />
                <line x1="145" y1="16" x2="145" y2="40" stroke="#020617" strokeWidth="2" />
                <line x1="455" y1="16" x2="455" y2="40" stroke="#020617" strokeWidth="2" />
              </svg>
            </div>

            {/* 1A. PENTADBIRAN & 1B. KURIKULUM SIDE BY SIDE */}
            <div className="w-full grid grid-cols-2 gap-2 items-start">
              {/* 1A. PENTADBIRAN */}
              <div className="flex flex-col items-center">
                <div className="w-full bg-[#0f294d] text-white text-center px-2 py-1 text-[9px] font-black uppercase tracking-wider border border-slate-950">
                  1A. PENTADBIRAN
                </div>
                {admin1ABoxes.length > 0 && (
                  <div className="w-full flex flex-col items-center">
                    {admin1ABoxes.map((box) => (
                      <React.Fragment key={box.id}>
                        <div className="w-[1.5px] h-1.5 bg-slate-950" />
                        <ClassicBox
                          role={box.role}
                          name={box.name}
                          accentBg="#eff6ff"
                          accentText="#1e3a8a"
                        />
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>

              {/* 1B. KURIKULUM / AKADEMIK */}
              <div className="flex flex-col items-center">
                <div className="w-full bg-[#0f766e] text-white text-center px-2 py-1 text-[9px] font-black uppercase tracking-wider border border-slate-950">
                  1B. KURIKULUM / AKADEMIK
                </div>
                {kurikulum1BBoxes.length > 0 && (
                  <div className="w-full flex flex-col items-center">
                    {kurikulum1BBoxes.map((box) => (
                      <React.Fragment key={box.id}>
                        <div className="w-[1.5px] h-1.5 bg-slate-950" />
                        <ClassicBox
                          role={box.role}
                          name={box.name}
                          accentBg="#f0fdfa"
                          accentText="#115e59"
                        />
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* -------- PILLAR 2: PK HAL EHWAL MURID (Spans 3 cols) -------- */}
          <div className="col-span-3 flex flex-col items-center">
            <div className="w-full border-2 border-slate-950 bg-white text-center">
              <div className="bg-[#065f46] text-white px-2 py-1 text-[9.5px] font-black uppercase tracking-wider border-b border-slate-950">
                {leadership.pkhem.roleTitle}
              </div>
              <div className="px-2 py-1.5 text-[11px] font-black text-slate-950 uppercase">
                {leadership.pkhem.isAssigned ? leadership.pkhem.name : 'PK HEM'}
              </div>
            </div>

            {(hemBoxes.length > 0 || hem.guruKelas.length > 0) && (
              <>
                <div className="w-[1.5px] h-3.5 bg-slate-950" />
                <div className="w-full bg-[#047857] text-white text-center px-2 py-1 text-[9px] font-black uppercase tracking-wider border border-slate-950">
                  2. HAL EHWAL MURID (HEM)
                </div>
              </>
            )}

            {hemBoxes.map((box) => (
              <React.Fragment key={box.id}>
                <div className="w-[1.5px] h-1.5 bg-slate-950" />
                <ClassicBox
                  role={box.role}
                  name={box.name}
                  accentBg="#ecfdf5"
                  accentText="#065f46"
                />
              </React.Fragment>
            ))}

            {/* Consolidated Guru Kelas Tahun 1 - Tahun 6 Box (Sparse: only if >= 1 filled) */}
            {hem.guruKelas.length > 0 && (
              <>
                <div className="w-[1.5px] h-1.5 bg-slate-950" />
                <div className="w-full bg-white border border-slate-950 text-left break-inside-avoid">
                  <div className="bg-[#ecfdf5] text-[#065f46] px-1.5 py-0.5 text-[8.5px] font-black uppercase text-center border-b border-slate-950">
                    GURU KELAS TAHUN 1 – TAHUN 6
                  </div>
                  <div className="divide-y divide-slate-300">
                    {hem.guruKelas.map((gk) => (
                      <div
                        key={gk.yearLevel}
                        className="px-1.5 py-0.5 flex items-baseline justify-between gap-1 text-[8.5px]"
                      >
                        <span className="font-black text-slate-800 shrink-0">
                          {gk.classLabel}:
                        </span>
                        <span className="font-bold text-slate-950 uppercase text-right truncate">
                          {gk.teacherName}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* -------- PILLAR 3: PK KOKURIKULUM (Spans 3 cols) -------- */}
          <div className="col-span-3 flex flex-col items-center">
            <div className="w-full border-2 border-slate-950 bg-white text-center">
              <div className="bg-[#5b21b6] text-white px-2 py-1 text-[9.5px] font-black uppercase tracking-wider border-b border-slate-950">
                {leadership.pkkk.roleTitle}
              </div>
              <div className="px-2 py-1.5 text-[11px] font-black text-slate-950 uppercase">
                {leadership.pkkk.isAssigned ? leadership.pkkk.name : 'PK KOKURIKULUM'}
              </div>
            </div>

            {kokoBoxes.length > 0 && (
              <>
                <div className="w-[1.5px] h-3.5 bg-slate-950" />
                <div className="w-full bg-[#6d28d9] text-white text-center px-2 py-1 text-[9px] font-black uppercase tracking-wider border border-slate-950">
                  3. KOKURIKULUM &amp; SUKAN
                </div>
              </>
            )}

            {kokoBoxes.map((box) => (
              <React.Fragment key={box.id}>
                <div className="w-[1.5px] h-1.5 bg-slate-950" />
                <ClassicBox
                  role={box.role}
                  name={box.name}
                  coAdvisors={box.coAdvisors}
                  accentBg="#f5f3ff"
                  accentText="#5b21b6"
                />
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CartaIndukLengkapView;
