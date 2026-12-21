import JSZip from 'jszip';
import {
  MySGJawatankuasaItem,
  TeacherWorkloadRadarItem,
  normalizeJawatankuasaIndukKey,
} from './mysgJawatankuasaCatalog';
import { extractKokoUnitNameFromItem } from './kokoMysgSync';
import { normalizeActiveSchoolCode } from './schoolTenant';

export interface BatchSuratLantikanExportParams {
  teachers: TeacherWorkloadRadarItem[];
  items: MySGJawatankuasaItem[];
  schoolCode: string;
  schoolName: string;
  schoolLogoUrl?: string;
  academicYear: string;
  tarikhSurat: string;
  principalName: string;
  rujKamiPrefix?: string;
  includeAcceptanceSlip?: boolean;
}

export interface BatchExportResult {
  ok: boolean;
  count: number;
  filename: string;
  message: string;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeFileSlug(raw: string, maxLen = 50): string {
  return (
    String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, maxLen) || 'GURU'
  );
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

async function imageUrlToDataUri(url: string): Promise<string> {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (typeof window === 'undefined') return trimmed;

  const absoluteUrl = trimmed.startsWith('/')
    ? `${window.location.origin}${trimmed}`
    : trimmed;

  try {
    const resp = await fetch(absoluteUrl, { mode: 'cors' });
    if (resp.ok) {
      const blob = await resp.blob();
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
      if (dataUrl.startsWith('data:image/')) return dataUrl;
    }
  } catch {
    // Fall back to img + canvas attempt below
  }

  try {
    const canvasDataUrl = await new Promise<string>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 160;
          const h = img.naturalHeight || img.height || 160;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve('');
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve('');
        }
      };
      img.onerror = () => resolve('');
      img.src = absoluteUrl;
    });
    if (canvasDataUrl.startsWith('data:image/')) return canvasDataUrl;
  } catch {
    // Ignore and return original URL
  }

  return absoluteUrl;
}

export async function resolveSchoolLogoForExport(
  rawLogoUrl?: string,
  schoolCode?: string
): Promise<string> {
  let candidate = String(rawLogoUrl || '').trim();

  if (!candidate && typeof window !== 'undefined') {
    const normCode = normalizeActiveSchoolCode(schoolCode || 'YCC3404');
    candidate = localStorage.getItem(`isepadu_school_logo_${normCode}`) || '';
  }

  if (!candidate && typeof document !== 'undefined') {
    const domImg = document.querySelector('img[alt*="Logo Sekolah"]') as HTMLImageElement | null;
    if (domImg?.src) {
      candidate = domImg.src;
    }
  }

  if (!candidate) return '';
  return imageUrlToDataUri(candidate);
}

export function buildTeacherLetterFragmentHtml(params: {
  teacherRadar: TeacherWorkloadRadarItem;
  index: number;
  items: MySGJawatankuasaItem[];
  schoolCode: string;
  schoolName: string;
  schoolLogoUrl?: string;
  academicYear: string;
  tarikhSurat: string;
  principalName: string;
  rujKamiPrefix?: string;
  includeAcceptanceSlip?: boolean;
}): string {
  const {
    teacherRadar,
    index,
    items,
    schoolCode,
    schoolName,
    schoolLogoUrl,
    academicYear,
    tarikhSurat,
    principalName,
    rujKamiPrefix,
    includeAcceptanceSlip = true,
  } = params;

  const rujCode =
    rujKamiPrefix ||
    `${schoolCode}/100-MYSG/${academicYear}(${String(index + 1).padStart(2, '0')}-${teacherRadar.teacherName
      .slice(0, 6)
      .replace(/\s+/g, '')})`;

  const tId = (teacherRadar.teacherId || '').trim();
  const tNameUpper = (teacherRadar.teacherName || '').trim().toUpperCase();
  const matchesTeacher = (co: { teacherId?: string; teacherName?: string }) =>
    (tId && co.teacherId === tId) ||
    (tNameUpper && (co.teacherName || '').trim().toUpperCase() === tNameUpper);

  const coUnitsByInduk = new Map<string, string[]>();
  items.forEach((it) => {
    if (!Array.isArray(it.kokoPenasihatBersama) || it.kokoPenasihatBersama.length === 0) {
      return;
    }
    if (!it.kokoPenasihatBersama.some(matchesTeacher)) return;
    const indukKey = normalizeJawatankuasaIndukKey(it.jawatankuasaInduk);
    const unitName = extractKokoUnitNameFromItem(it) || it.jawatanRasmi;
    const list = coUnitsByInduk.get(indukKey) || [];
    if (unitName && !list.includes(unitName)) {
      list.push(unitName);
    }
    coUnitsByInduk.set(indukKey, list);
  });

  const representedIndukKeys = new Set(
    teacherRadar.ahliPositions.map((p) => normalizeJawatankuasaIndukKey(p.jawatankuasaInduk))
  );
  const extraCoOnlyRows = items.filter((it) => {
    if (!Array.isArray(it.kokoPenasihatBersama) || !it.kokoPenasihatBersama.some(matchesTeacher)) {
      return false;
    }
    const indukKey = normalizeJawatankuasaIndukKey(it.jawatankuasaInduk);
    return !representedIndukKeys.has(indukKey);
  });

  const jrTableHtml =
    teacherRadar.positions.length > 0
      ? `<table>
          <thead>
            <tr>
              <th style="width:28pt;text-align:center;">Bil</th>
              <th style="width:82pt;text-align:left;">Bidang</th>
              <th style="text-align:left;">Jawatan Rasmi (JR) &amp; Jawatankuasa Induk</th>
              <th style="width:80pt;text-align:center;">Tahap / Mata</th>
            </tr>
          </thead>
          <tbody>
            ${teacherRadar.positions
              .map((pos, idx) => {
                const unitLabel = extractKokoUnitNameFromItem(pos);
                return `<tr>
                  <td style="text-align:center;">${idx + 1}</td>
                  <td style="font-weight:bold;">${escapeHtml(pos.pillar)}</td>
                  <td>
                    <div style="font-weight:bold;">${escapeHtml(pos.jawatanRasmi)}${
                  unitLabel ? ` — Unit: ${escapeHtml(unitLabel)}` : ''
                }</div>
                    <div style="font-size:8.5pt;color:#334155;">${escapeHtml(
                      pos.jawatankuasaInduk
                    )} &middot; Kod: ${escapeHtml(pos.kodMySG)} (${escapeHtml(
                  pos.skpmBucket
                )})</div>
                  </td>
                  <td style="text-align:center;font-weight:bold;">${escapeHtml(
                    pos.tahapBeban
                  )} (${pos.mataBeban}m)</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>`
      : `<div style="border:1px solid #000;padding:6pt 8pt;font-style:italic;font-size:9pt;margin-bottom:8pt;">Tiada lantikan Jawatan Rasmi (JR) utama direkodkan bagi Sesi ${escapeHtml(
          academicYear
        )}.</div>`;

  const hasAnyJkRows = teacherRadar.ahliPositions.length > 0 || extraCoOnlyRows.length > 0;
  const jkTableHtml = hasAnyJkRows
    ? `<table>
        <thead>
          <tr>
            <th style="width:28pt;text-align:center;">Bil</th>
            <th style="width:82pt;text-align:left;">Bidang</th>
            <th style="text-align:left;">Jawatankuasa Induk (JK)</th>
            <th style="width:140pt;text-align:left;">Peranan &amp; Mata</th>
          </tr>
        </thead>
        <tbody>
          ${teacherRadar.ahliPositions
            .map((pos, idx) => {
              const unitNames =
                coUnitsByInduk.get(normalizeJawatankuasaIndukKey(pos.jawatankuasaInduk)) || [];
              return `<tr>
                <td style="text-align:center;">${idx + 1}</td>
                <td style="font-weight:bold;">${escapeHtml(pos.pillar)}</td>
                <td>
                  <div style="font-weight:bold;">${escapeHtml(pos.jawatankuasaInduk)}</div>
                  ${
                    unitNames.length > 0
                      ? `<div style="font-size:8.5pt;color:#334155;margin-top:2pt;">Unit: ${escapeHtml(
                          unitNames.join(', ')
                        )}</div>`
                      : ''
                  }
                </td>
                <td>${
                  unitNames.length > 0
                    ? 'Guru Penasihat Bersama (1m)'
                    : 'Ahli Jawatankuasa (AJK &middot; 1m)'
                }</td>
              </tr>`;
            })
            .join('')}
          ${extraCoOnlyRows
            .map((it, eIdx) => {
              const unitName = extractKokoUnitNameFromItem(it);
              return `<tr>
                <td style="text-align:center;">${teacherRadar.ahliPositions.length + eIdx + 1}</td>
                <td style="font-weight:bold;">${escapeHtml(it.pillar)}</td>
                <td>
                  <div style="font-weight:bold;">${escapeHtml(it.jawatankuasaInduk)}</div>
                  ${
                    unitName
                      ? `<div style="font-size:8.5pt;color:#334155;margin-top:2pt;">Unit: ${escapeHtml(
                          unitName
                        )}</div>`
                      : ''
                  }
                </td>
                <td>Guru Penasihat Bersama (Teras JK Induk sama &middot; 0m)</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>`
    : `<div style="border:1px solid #000;padding:6pt 8pt;font-style:italic;font-size:9pt;margin-bottom:8pt;">Tiada keahlian Ahli Jawatankuasa (AJK) tambahan direkodkan bagi Sesi ${escapeHtml(
        academicYear
      )}.</div>`;

  const acceptanceSlipHtml = includeAcceptanceSlip
    ? `<div style="margin-top:12pt;padding-top:8pt;border-top:1.5pt dashed #000;font-size:9pt;">
        <div style="font-size:8pt;font-weight:bold;color:#334155;margin-bottom:4pt;">
          KERATAN AKUAN PENERIMAAN LANTIKAN (POTONG &amp; KEMBALIKAN KEPADA PK PENTADBIRAN) &mdash; SESI ${escapeHtml(
            academicYear
          )}
        </div>
        <div style="font-weight:bold;text-decoration:underline;text-align:center;margin-bottom:4pt;">
          SURAT AKUAN PENERIMAAN PELANTIKAN JAWATANKUASA PENGURUSAN SEKOLAH (MYSG) SESI ${escapeHtml(
            academicYear
          )}
        </div>
        <p style="margin:4pt 0;">
          Saya, <strong>${escapeHtml(
            teacherRadar.teacherName
          )}</strong>, dengan ini mengesahkan bahawa saya <strong>MENERIMA</strong> pelantikan rasmi dalam Jawatankuasa Pengurusan Sekolah bagi Sesi Persekolahan ${escapeHtml(
            academicYear
          )} seperti yang dinyatakan dalam surat rujukan <strong>${escapeHtml(
            rujCode
          )}</strong> dan berjanji akan melaksanakan amanah tersebut mengikut piawaian SKPM Kualiti@Sekolah.
        </p>
        <table style="border:none;margin-top:10pt;">
          <tr>
            <td style="border:none;width:52%;padding:0;">
              <div>Tandatangan Guru: ........................................</div>
              <div style="margin-top:4pt;">Nama: <strong>${escapeHtml(
                teacherRadar.teacherName
              )}</strong></div>
            </td>
            <td style="border:none;width:48%;padding:0;">
              <div>Tarikh: ........................................</div>
              <div style="margin-top:4pt;">Disaksikan oleh: Guru Besar / PK Pentadbiran</div>
            </td>
          </tr>
        </table>
      </div>`
    : '';

  const logoCellHtml = schoolLogoUrl
    ? `<img src="${escapeHtml(
        schoolLogoUrl
      )}" width="54" height="54" alt="Logo Sekolah" style="width:54pt;height:54pt;object-fit:contain;display:block;" />`
    : `<div style="width:52pt;height:52pt;border:1.5pt solid #000;text-align:center;line-height:50pt;font-weight:bold;font-size:9pt;">${escapeHtml(
        schoolCode
      )}</div>`;

  return `<div class="surat-letter">
    <table style="border:none;border-bottom:2px solid #000;padding-bottom:6pt;margin:0 0 8pt 0;">
      <tr>
        <td style="border:none;width:62pt;padding:0 8pt 6pt 0;vertical-align:middle;">
          ${logoCellHtml}
        </td>
        <td style="border:none;padding:0 6pt 6pt 0;vertical-align:middle;">
          <div style="font-weight:bold;font-size:12pt;text-transform:uppercase;">${escapeHtml(
            schoolName
          )}</div>
          <div style="font-size:8.5pt;font-weight:bold;color:#334155;">KOD SEKOLAH: ${escapeHtml(
            schoolCode
          )} &bull; KEMENTERIAN PENDIDIKAN MALAYSIA</div>
        </td>
        <td style="border:none;width:128pt;padding:0 0 6pt 0;vertical-align:middle;text-align:right;">
          <div style="border:1.5pt solid #000;padding:4pt 6pt;text-align:center;">
            <div style="font-size:8pt;font-weight:bold;">WATIKAH PELANTIKAN MYSG</div>
            <div style="font-size:8pt;font-weight:bold;">SESI ${escapeHtml(academicYear)}</div>
          </div>
        </td>
      </tr>
    </table>

    <table style="border:none;margin:0 0 6pt 0;">
      <tr>
        <td style="border:none;padding:0;font-size:9pt;"><strong>Ruj. Kami:</strong> ${escapeHtml(
          rujCode
        )}</td>
        <td style="border:none;padding:0;font-size:9pt;text-align:right;"><strong>Tarikh:</strong> ${escapeHtml(
          tarikhSurat
        )}</td>
      </tr>
    </table>

    <div style="margin:6pt 0;">
      <div>Kepada,</div>
      <div style="font-weight:bold;font-size:11pt;text-transform:uppercase;">${escapeHtml(
        teacherRadar.teacherName
      )}</div>
      <div>Guru ${escapeHtml(schoolName)}</div>
    </div>

    <div style="margin:6pt 0;">Tuan / Puan,</div>

    <div style="font-weight:bold;text-decoration:underline;text-transform:uppercase;margin:6pt 0;">
      PELANTIKAN RASMI JAWATANKUASA PENGURUSAN SEKOLAH (PENYELARAS &amp; AHLI JAWATANKUASA) BAGI SESI PERSEKOLAHAN ${escapeHtml(
        academicYear
      )}
    </div>

    <p style="margin:5pt 0;">Dengan segala hormatnya perkara di atas adalah dirujuk.</p>

    <p style="margin:5pt 0;text-align:justify;">
      2. Sukacita dimaklumkan bahawa pihak pengurusan <strong>${escapeHtml(
        schoolName
      )}</strong> dengan ini melantik tuan/puan secara rasmi untuk menjalankan tugas dalam Jawatankuasa Pengurusan Sekolah (Pentadbiran, Kurikulum, Hal Ehwal Murid &amp; Kokurikulum) bagi <strong>Sesi Persekolahan ${escapeHtml(
    academicYear
  )}</strong> dengan jumlah beban keseluruhan <strong>${
    teacherRadar.totalMata
  } Mata Beban MySG</strong> seperti ketetapan berikut:
    </p>

    <div style="background:#f1f5f9;border:1px solid #000;padding:4pt 6pt;font-weight:bold;font-size:9pt;margin-top:6pt;">
      JADUAL A. JAWATAN RASMI (JR): PENYELARAS / SETIAUSAHA / KETUA PANITIA (${
        teacherRadar.positions.length
      } JAWATAN) &mdash; SUB-JUMLAH JR: ${teacherRadar.jrMata} MATA
    </div>
    ${jrTableHtml}

    <div style="background:#f1f5f9;border:1px solid #000;padding:4pt 6pt;font-weight:bold;font-size:9pt;margin-top:6pt;">
      JADUAL B. AHLI JAWATANKUASA INDUK (JK) (${
        teacherRadar.ahliPositions.length
      } JAWATANKUASA) &mdash; SUB-JUMLAH JK: ${teacherRadar.ahliPositions.length} MATA
    </div>
    ${jkTableHtml}

    <div style="border:1px solid #000;background:#f8fafc;padding:5pt 8pt;font-weight:bold;font-size:9pt;margin:6pt 0;">
      RUMUSAN MATA BEBAN TUGAS MYSG (SESI ${escapeHtml(academicYear)}): JR (${
    teacherRadar.jrMata
  }m) + JK (${teacherRadar.ahliCount}m) = JUMLAH ${teacherRadar.totalMata} MATA
    </div>

    <p style="margin:5pt 0;text-align:justify;">
      3. Semoga dengan pelantikan ini, tuan/puan dapat melaksanakan amanah dan tanggungjawab secara profesional demi kecemerlangan murid dan sekolah sepanjang Sesi Persekolahan ${escapeHtml(
        academicYear
      )}.
    </p>

    <div style="margin-top:6pt;">Sekian, terima kasih.</div>
    <div style="font-weight:bold;margin-top:4pt;">&ldquo;MALAYSIA MADANI&rdquo;</div>
    <div style="font-weight:bold;">&ldquo;BERKHIDMAT UNTUK NEGARA&rdquo;</div>

    <div style="margin-top:14pt;">
      <div>Saya yang menjalankan amanah,</div>
      <div style="margin-top:26pt;border-bottom:1px solid #000;width:170pt;"></div>
      <div style="font-weight:bold;text-transform:uppercase;margin-top:3pt;">(${escapeHtml(
        principalName
      )})</div>
      <div>Guru Besar,</div>
      <div>${escapeHtml(schoolName)}</div>
    </div>

    ${acceptanceSlipHtml}
  </div>`;
}

function wrapWordDocumentHtml(title: string, bodyInnerHtml: string): string {
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40"
      lang="ms">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    @page WordSection1 {
      size: 21cm 29.7cm;
      margin: 1.4cm 1.5cm 1.4cm 1.5cm;
      mso-header-margin: 1cm;
      mso-footer-margin: 1cm;
    }
    div.WordSection1 { page: WordSection1; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 10pt;
      line-height: 1.38;
      color: #000000;
      background: #ffffff;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 2pt;
      margin-bottom: 6pt;
    }
    th, td {
      border: 1px solid #000000;
      padding: 4pt 6pt;
      font-size: 9pt;
      vertical-align: top;
    }
    th {
      background-color: #f8fafc;
      font-weight: bold;
    }
  </style>
</head>
<body>
  <div class="WordSection1">
    ${bodyInnerHtml}
  </div>
</body>
</html>`;
}

export function buildAllTeachersWordDocumentHtml(params: BatchSuratLantikanExportParams): string {
  const { teachers } = params;
  const fragments = teachers.map((teacherRadar, idx) =>
    buildTeacherLetterFragmentHtml({
      ...params,
      teacherRadar,
      index: idx,
    })
  );
  const joined = fragments.join(
    '\n<br clear="all" style="page-break-before:always;mso-break-type:page-break;" />\n'
  );
  return wrapWordDocumentHtml(
    `Semua Surat Lantikan Guru Sesi ${params.academicYear}`,
    joined
  );
}

export function buildSingleTeacherWordDocumentHtml(
  params: Omit<BatchSuratLantikanExportParams, 'teachers'> & {
    teacherRadar: TeacherWorkloadRadarItem;
    index: number;
  }
): string {
  const fragment = buildTeacherLetterFragmentHtml(params);
  return wrapWordDocumentHtml(
    `Surat Lantikan ${params.teacherRadar.teacherName} Sesi ${params.academicYear}`,
    fragment
  );
}

export async function downloadAllSuratPelantikanWord(
  params: BatchSuratLantikanExportParams
): Promise<BatchExportResult> {
  if (!params.teachers.length) {
    return {
      ok: false,
      count: 0,
      filename: '',
      message: 'Tiada guru yang mempunyai lantikan MySG untuk dimuat turun.',
    };
  }
  const resolvedLogo = await resolveSchoolLogoForExport(params.schoolLogoUrl, params.schoolCode);
  const docHtml = buildAllTeachersWordDocumentHtml({
    ...params,
    schoolLogoUrl: resolvedLogo,
  });
  const aySlug = (params.academicYear || '2026').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const filename = `Semua_Surat_Lantikan_Guru_Sesi_${aySlug}.doc`;
  const blob = new Blob(['\ufeff', docHtml], {
    type: 'application/msword;charset=utf-8',
  });
  triggerBlobDownload(blob, filename);
  return {
    ok: true,
    count: params.teachers.length,
    filename,
    message: `Berjaya memuat turun semua ${params.teachers.length} surat pelantikan (berlencana sekolah) ke dalam fail Word "${filename}".`,
  };
}

export async function downloadAllSuratPelantikanZip(
  params: BatchSuratLantikanExportParams
): Promise<BatchExportResult> {
  if (!params.teachers.length) {
    return {
      ok: false,
      count: 0,
      filename: '',
      message: 'Tiada guru yang mempunyai lantikan MySG untuk dimuat turun.',
    };
  }

  const resolvedLogo = await resolveSchoolLogoForExport(params.schoolLogoUrl, params.schoolCode);
  const resolvedParams: BatchSuratLantikanExportParams = {
    ...params,
    schoolLogoUrl: resolvedLogo,
  };

  const zip = new JSZip();
  const aySlug = (params.academicYear || '2026').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const folder = zip.folder(`Surat_Lantikan_Sesi_${aySlug}`) || zip;

  const combinedHtml = buildAllTeachersWordDocumentHtml(resolvedParams);
  folder.file(`00_SEMUA_SURAT_DIGABUNGKAN_Sesi_${aySlug}.doc`, `\ufeff${combinedHtml}`);

  params.teachers.forEach((teacherRadar, idx) => {
    const singleHtml = buildSingleTeacherWordDocumentHtml({
      ...resolvedParams,
      teacherRadar,
      index: idx,
    });
    const num = String(idx + 1).padStart(2, '0');
    const teacherSlug = sanitizeFileSlug(teacherRadar.teacherName, 45);
    folder.file(`${num}_Surat_Lantikan_${teacherSlug}_Sesi_${aySlug}.doc`, `\ufeff${singleHtml}`);
  });

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const filename = `Semua_Surat_Lantikan_Individu_Sesi_${aySlug}.zip`;
  triggerBlobDownload(zipBlob, filename);

  return {
    ok: true,
    count: params.teachers.length,
    filename,
    message: `Berjaya memuat turun arkib ZIP "${filename}" (${params.teachers.length} fail individu guru + 1 fail gabungan Word dengan lencana sekolah).`,
  };
}
