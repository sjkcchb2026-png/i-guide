import React, { useState } from 'react';
import { isLegacyDefaultSchool } from '../../utils/schoolTenant';

interface CartaOfficialHeaderProps {
  chartTitle: string;
  schoolName: string;
  schoolCode: string;
  academicYear: string;
  schoolLogo?: string;
  accentColor?: string;
  variant?: 'modern' | 'classic';
}

export const CartaOfficialHeader: React.FC<CartaOfficialHeaderProps> = ({
  chartTitle,
  schoolName,
  schoolCode,
  academicYear,
  schoolLogo,
  accentColor = '#0f294d',
  variant = 'modern',
}) => {
  const [logoFailed, setLogoFailed] = useState(false);

  const normalizedUpper = schoolName.toUpperCase().trim();
  const formattedSchoolHeading = isLegacyDefaultSchool(schoolCode)
    ? `SJK (C) CHUNG HUA BALINGIAN (${schoolCode.toUpperCase()}), SARAWAK`
    : `${normalizedUpper} (${schoolCode.toUpperCase()})`;

  const crestFallback = (
    <div
      className="w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 border-2 font-black tracking-tight shadow-sm"
      style={{
        borderColor: variant === 'classic' ? '#1e293b' : accentColor,
        backgroundColor: variant === 'classic' ? '#f8fafc' : accentColor,
        color: variant === 'classic' ? '#0f172a' : '#ffffff',
      }}
    >
      <span className="text-[11px] leading-none">
        {isLegacyDefaultSchool(schoolCode) ? 'CHB' : schoolCode.slice(0, 4)}
      </span>
      <span className="text-[8px] font-bold opacity-80 mt-0.5 leading-none">
        {schoolCode.toUpperCase()}
      </span>
    </div>
  );

  return (
    <div
      className={`w-full flex items-center justify-between gap-4 pb-3 mb-4 ${
        variant === 'classic'
          ? 'border-b-2 border-slate-900'
          : 'border-b-2 border-slate-200'
      }`}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {schoolLogo && !logoFailed ? (
          <div className="w-12 h-12 rounded-xl bg-white border border-slate-300 flex items-center justify-center p-1 shrink-0 overflow-hidden">
            <img
              src={schoolLogo}
              alt={`Lencana ${schoolName}`}
              onError={() => setLogoFailed(true)}
              className="w-full h-full object-contain"
            />
          </div>
        ) : (
          crestFallback
        )}

        <div className="min-w-0">
          <h2
            className="text-base sm:text-lg font-black uppercase tracking-wide leading-tight"
            style={{ color: variant === 'classic' ? '#0f172a' : accentColor }}
          >
            {chartTitle}
          </h2>
          <p className="text-xs sm:text-sm font-bold text-slate-800 uppercase tracking-tight mt-0.5">
            {formattedSchoolHeading}
          </p>
        </div>
      </div>

      <div className="shrink-0 text-right border border-slate-300 bg-slate-50 px-3 py-1.5 rounded-lg">
        <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
          SESI PERSEKOLAHAN
        </div>
        <div
          className="text-sm font-black tracking-wide leading-tight"
          style={{ color: variant === 'classic' ? '#0f172a' : accentColor }}
        >
          {academicYear}
        </div>
      </div>
    </div>
  );
};

export default CartaOfficialHeader;
