import type { PrizeReceipt, WinnerReceiptStatus } from '@/types';
import { formatPrizeTierLabel } from './prizeTierCatalog';

const STATUS_LABELS_ID: Record<WinnerReceiptStatus, string> = {
  pending: 'Menunggu',
  draft: 'Draf',
  issued: 'Diterbitkan',
  handed_over: 'Sudah Diserahkan',
};

const TIER_LABELS_ID: Record<string, string> = {
  grand: 'Hadiah Utama (Grand Prize)',
  main: 'Hadiah Utama',
  special: 'Hadiah Spesial',
  lucky: 'Hadiah Hiburan',
};

export interface PdfJpegImage {
  width: number;
  height: number;
  bytes: Uint8Array;
}

export interface ExportedReceiptPdf {
  fileName: string;
  blobUrl: string;
  hasLogos: boolean;
}

export function getReceiptStatusLabelId(status?: WinnerReceiptStatus | string): string {
  if (!status) return 'Menunggu';
  return STATUS_LABELS_ID[status as WinnerReceiptStatus] || status;
}

export function getPrizeCategoryLabelId(category?: string): string {
  if (!category) return 'Hadiah Marathon';
  return TIER_LABELS_ID[category.toLowerCase()] || formatPrizeTierLabel(category);
}

export function formatIndonesianDateTime(isoDate?: string | null): string {
  if (!isoDate) return '-';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '-';
  return parsed.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sanitizePdfText(input: string): string {
  const normalized = input
    .replaceAll('\u00d7', 'x')
    .replaceAll('\u2014', '-')
    .replaceAll('\u2013', '-')
    .replaceAll('\u2022', '-')
    .replace(/[^\x20-\x7E]/g, ' ');
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['-'];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load logo image: ${src}`));
    img.src = src;
  });
}

async function imageAssetToDataUrl(src: string): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  try {
    const img = await loadImageElement(src);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return src;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return src;
  }
}

/**
 * Render official BCA_Logo.png × Citraland_Logo.png dark navy header pill badge
 * at crisp 3x print DPI into raw JPEG bytes for PDF XObject embedding.
 */
async function renderBrandLogoBadgeJpeg(): Promise<PdfJpegImage | null> {
  if (typeof document === 'undefined' || typeof atob === 'undefined') return null;
  try {
    const [bcaImg, citraImg] = await Promise.all([
      loadImageElement('/assets/brand-welcome/BCA_Logo.png'),
      loadImageElement('/assets/brand-welcome/Citraland_Logo.png'),
    ]);

    const width = 540;
    const height = 112;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // White backing around rounded badge matching white A4 paper
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    // Navy rounded pill container (#071B32) matching Preview header
    const r = 16;
    const pad = 2;
    const bw = width - pad * 2;
    const bh = height - pad * 2;
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + bw - r, pad);
    ctx.quadraticCurveTo(pad + bw, pad, pad + bw, pad + r);
    ctx.lineTo(pad + bw, pad + bh - r);
    ctx.quadraticCurveTo(pad + bw, pad + bh, pad + bw - r, pad + bh);
    ctx.lineTo(pad + r, pad + bh);
    ctx.quadraticCurveTo(pad, pad + bh, pad, pad + bh - r);
    ctx.lineTo(pad, pad + r);
    ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();
    ctx.fillStyle = '#071B32';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#1B3654';
    ctx.stroke();

    // Draw BCA_Logo.png (left)
    const bcaTargetH = 58;
    const bcaTargetW = (bcaImg.naturalWidth / Math.max(1, bcaImg.naturalHeight)) * bcaTargetH;
    const bcaX = 34;
    const bcaY = (height - bcaTargetH) / 2;
    ctx.drawImage(bcaImg, bcaX, bcaY, bcaTargetW, bcaTargetH);

    // Draw "x" separator
    const sepX = bcaX + bcaTargetW + 30;
    ctx.fillStyle = '#9BAFC2';
    ctx.font = '600 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('×', sepX, height / 2 + 1);

    // Draw Citraland_Logo.png (right)
    const citraTargetH = 66;
    const citraTargetW =
      (citraImg.naturalWidth / Math.max(1, citraImg.naturalHeight)) * citraTargetH;
    const citraX = sepX + 30;
    const citraY = (height - citraTargetH) / 2;
    ctx.drawImage(citraImg, citraX, citraY, citraTargetW, citraTargetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { width, height, bytes };
  } catch {
    return null;
  }
}

/**
 * Build a valid single-page A4 PDF (595 x 842 pt) in formal Bahasa Indonesia
 * for TANDA TERIMA PENYERAHAN HADIAH without external runtime dependencies.
 */
export function buildReceiptPdfBytes(
  receipt: PrizeReceipt,
  brandLogoBadge?: PdfJpegImage | null
): Uint8Array {
  const cmds: string[] = [];

  const drawText = (
    x: number,
    y: number,
    text: string,
    font: 'F1' | 'F2' = 'F1',
    size = 10,
    rgb: [number, number, number] = [0.08, 0.12, 0.2]
  ) => {
    cmds.push(
      `BT /${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x} ${y} Tm (${sanitizePdfText(
        text
      )}) Tj ET`
    );
  };

  const drawRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    strokeRgb: [number, number, number] = [0.78, 0.83, 0.89],
    fillRgb?: [number, number, number],
    lineWidth = 0.8
  ) => {
    cmds.push(`${lineWidth} w ${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG`);
    if (fillRgb) {
      cmds.push(`${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg ${x} ${y} ${w} ${h} re B`);
    } else {
      cmds.push(`${x} ${y} ${w} ${h} re S`);
    }
  };

  const drawLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgb: [number, number, number] = [0.1, 0.18, 0.3],
    lineWidth = 1
  ) => {
    cmds.push(`${lineWidth} w ${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  const eventName = receipt.event_name || 'BCA x CitraLand Marathon 2026';
  const handoverFormatted = formatIndonesianDateTime(receipt.handover_date);
  const statusLabel = getReceiptStatusLabelId(receipt.status).toUpperCase();
  const prizeCatLabel = getPrizeCategoryLabelId(receipt.prize_category);

  // Outer document frame
  drawRect(36, 36, 523, 770, [0.75, 0.81, 0.88], undefined, 1);

  // Header band: official PNG badge when loaded in browser/Tauri, clean vector pill fallback otherwise
  if (brandLogoBadge) {
    const drawW = 166;
    const drawH = (drawW * brandLogoBadge.height) / Math.max(1, brandLogoBadge.width);
    cmds.push(`q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} 54 756 cm\n/Im1 Do\nQ`);
    drawText(
      54,
      743,
      'BCA x CITRALAND MARATHON 2026 - DOKUMEN RESMI SERAH TERIMA',
      'F2',
      8,
      [0.28, 0.35, 0.44]
    );
  } else {
    drawText(54, 772, 'BCA x CitraLand Marathon 2026', 'F2', 16, [0, 0.36, 0.67]);
    drawText(54, 754, 'DOKUMEN RESMI SERAH TERIMA HADIAH PESERTA', 'F2', 9, [0, 0.48, 0.33]);
  }

  drawText(395, 774, 'NOMOR TANDA TERIMA', 'F2', 8, [0.38, 0.45, 0.54]);
  drawText(395, 758, receipt.receipt_number || '-', 'F2', 12, [0.05, 0.11, 0.2]);
  drawText(395, 743, `STATUS: ${statusLabel}`, 'F2', 8, [0.12, 0.45, 0.4]);

  drawLine(54, 732, 541, 732, [0.05, 0.15, 0.3], 1.6);

  // Document Title
  drawText(152, 696, 'TANDA TERIMA PENYERAHAN HADIAH', 'F2', 16, [0.05, 0.11, 0.2]);
  drawText(
    86,
    678,
    'Dokumen resmi ini menerangkan penyerahan dan penerimaan hadiah BCA x CitraLand Marathon 2026.',
    'F1',
    9.5,
    [0.32, 0.38, 0.47]
  );

  // Section 1: Informasi Kegiatan & Dokumen
  drawRect(54, 594, 487, 66, [0.78, 0.83, 0.89], [0.96, 0.98, 1], 0.8);
  drawRect(54, 640, 487, 20, [0.78, 0.83, 0.89], [0.91, 0.94, 0.98], 0.8);
  drawText(64, 646, 'INFORMASI KEGIATAN & TANDA TERIMA', 'F2', 9, [0.07, 0.16, 0.28]);

  drawText(64, 623, 'Nama Kegiatan:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(180, 623, eventName, 'F2', 10, [0.05, 0.11, 0.2]);
  drawText(64, 605, 'Nomor Tanda Terima:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(180, 605, receipt.receipt_number || '-', 'F2', 10, [0, 0.36, 0.67]);

  // Section 2: Data Penerima Hadiah
  drawRect(54, 474, 487, 106, [0.78, 0.83, 0.89], undefined, 0.8);
  drawRect(54, 560, 487, 20, [0.78, 0.83, 0.89], [0.91, 0.94, 0.98], 0.8);
  drawText(64, 566, 'DATA PENERIMA HADIAH', 'F2', 9, [0.07, 0.16, 0.28]);

  drawText(64, 542, 'Nama Penerima:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(180, 542, receipt.participant_name || '-', 'F2', 10.5, [0.05, 0.11, 0.2]);

  drawText(64, 522, 'Nomor Dada:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(180, 522, `BIB #${receipt.bib_number || '-'}`, 'F2', 10.5, [0, 0.36, 0.67]);

  drawText(64, 502, 'No. Identitas (KTP/Paspor):', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(
    180,
    502,
    receipt.recipient_id_card || 'Diverifikasi saat penyerahan',
    'F1',
    9.5,
    [0.12, 0.18, 0.26]
  );

  drawText(64, 483, 'Tanggal Penyerahan:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(180, 483, handoverFormatted, 'F1', 9.5, [0.12, 0.18, 0.26]);

  // Section 3: Rincian Hadiah
  drawRect(54, 344, 487, 114, [0.78, 0.83, 0.89], undefined, 0.8);
  drawRect(54, 438, 487, 20, [0.78, 0.83, 0.89], [0.91, 0.94, 0.98], 0.8);
  drawText(64, 444, 'RINCIAN HADIAH YANG DISERAHKAN', 'F2', 9, [0.07, 0.16, 0.28]);

  drawText(64, 419, 'Nama Hadiah:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(180, 419, receipt.prize_name || '-', 'F2', 11, [0.05, 0.11, 0.2]);

  drawText(64, 398, 'Kategori Hadiah:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  drawText(180, 398, prizeCatLabel, 'F1', 9.5, [0.12, 0.18, 0.26]);

  drawText(64, 377, 'Catatan / Keterangan:', 'F2', 8.5, [0.38, 0.45, 0.54]);
  const noteLines = wrapText(receipt.notes || 'Tidak ada catatan tambahan.', 62).slice(0, 2);
  noteLines.forEach((line, idx) => {
    drawText(180, 377 - idx * 14, line, 'F1', 9.5, [0.22, 0.28, 0.36]);
  });

  // Statement paragraph
  drawText(
    54,
    314,
    'Dengan menandatangani dokumen ini, Penerima menyatakan telah menerima hadiah dalam kondisi baik',
    'F1',
    9.5,
    [0.2, 0.26, 0.34]
  );
  drawText(
    54,
    299,
    'dan sesuai dengan data pemenang resmi yang terverifikasi oleh Panitia Penyelenggara.',
    'F1',
    9.5,
    [0.2, 0.26, 0.34]
  );

  // Signature Boxes
  drawRect(54, 152, 228, 126, [0.75, 0.8, 0.87], undefined, 0.8);
  drawText(124, 258, 'PENERIMA HADIAH', 'F2', 9.5, [0.25, 0.32, 0.42]);
  drawLine(76, 192, 260, 192, [0.5, 0.58, 0.68], 0.8);
  drawText(
    76,
    176,
    receipt.recipient_signature || receipt.participant_name || '-',
    'F2',
    10,
    [0.05, 0.11, 0.2]
  );
  drawText(76, 161, 'Pemenang / Penerima yang Sah', 'F1', 8.5, [0.42, 0.48, 0.58]);

  drawRect(313, 152, 228, 126, [0.75, 0.8, 0.87], undefined, 0.8);
  drawText(382, 258, 'PETUGAS PENYERAH', 'F2', 9.5, [0.25, 0.32, 0.42]);
  drawLine(335, 192, 519, 192, [0.5, 0.58, 0.68], 0.8);
  drawText(335, 176, receipt.authorized_staff || '-', 'F2', 10, [0.05, 0.11, 0.2]);
  drawText(335, 161, 'Panitia BCA x CitraLand Marathon 2026', 'F1', 8.5, [0.42, 0.48, 0.58]);

  // Footer
  drawLine(54, 90, 541, 90, [0.85, 0.88, 0.92], 0.6);
  drawText(
    74,
    72,
    'Dokumen resmi diterbitkan oleh Panitia Penyelenggara BCA x CitraLand Marathon 2026.',
    'F1',
    8.5,
    [0.42, 0.48, 0.58]
  );
  drawText(
    112,
    58,
    'Tanda terima ini bersifat final dan tidak dapat dipindahtangankan setelah disahkan.',
    'F1',
    8.5,
    [0.42, 0.48, 0.58]
  );

  const enc = new TextEncoder();
  const streamContent = cmds.join('\n');
  const pageResource = brandLogoBadge
    ? '<< /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Im1 7 0 R >> >>'
    : '<< /Font << /F1 4 0 R /F2 5 0 R >> >>';

  const objectBytes: Uint8Array[] = [
    enc.encode('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
    enc.encode('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
    enc.encode(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${pageResource} /Contents 6 0 R >>\nendobj\n`
    ),
    enc.encode(
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
    ),
    enc.encode(
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'
    ),
    enc.encode(
      `6 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`
    ),
  ];

  if (brandLogoBadge) {
    const imgHeader = enc.encode(
      `7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${brandLogoBadge.width} /Height ${brandLogoBadge.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${brandLogoBadge.bytes.length} >>\nstream\n`
    );
    const imgFooter = enc.encode('\nendstream\nendobj\n');
    const combinedImgObj = new Uint8Array(
      imgHeader.length + brandLogoBadge.bytes.length + imgFooter.length
    );
    combinedImgObj.set(imgHeader, 0);
    combinedImgObj.set(brandLogoBadge.bytes, imgHeader.length);
    combinedImgObj.set(imgFooter, imgHeader.length + brandLogoBadge.bytes.length);
    objectBytes.push(combinedImgObj);
  }

  const headerBytes = enc.encode('%PDF-1.4\n');
  const offsets: number[] = [0];
  let totalLen = headerBytes.length;
  for (const obj of objectBytes) {
    offsets.push(totalLen);
    totalLen += obj.length;
  }

  let xrefStr = `xref\n0 ${objectBytes.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xrefStr += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xrefStr += `trailer\n<< /Size ${objectBytes.length + 1} /Root 1 0 R >>\nstartxref\n${totalLen}\n%%EOF`;
  const xrefBytes = enc.encode(xrefStr);

  const out = new Uint8Array(totalLen + xrefBytes.length);
  let cursor = 0;
  out.set(headerBytes, cursor);
  cursor += headerBytes.length;
  for (const obj of objectBytes) {
    out.set(obj, cursor);
    cursor += obj.length;
  }
  out.set(xrefBytes, cursor);
  return out;
}

export async function exportReceiptPdf(receipt: PrizeReceipt): Promise<ExportedReceiptPdf> {
  const brandLogoBadge = await renderBrandLogoBadgeJpeg();
  const bytes = buildReceiptPdfBytes(receipt, brandLogoBadge);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const blob = new Blob([buffer as ArrayBuffer], { type: 'application/pdf' });
  const fileName = `Tanda-Terima-${receipt.receipt_number || receipt.bib_number}.pdf`;
  const blobUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {
    fileName,
    blobUrl,
    hasLogos: Boolean(brandLogoBadge),
  };
}

/**
 * Print a clean, standalone A4 certificate via a hidden non-display-none iframe
 * so Windows WebView2 and modern browsers never suffer clipped fixed-modal layouts.
 */
export async function printReceiptViaIframe(receipt: PrizeReceipt): Promise<void> {
  if (typeof document === 'undefined') return;

  const [bcaSrc, citraSrc] = await Promise.all([
    imageAssetToDataUrl('/assets/brand-welcome/BCA_Logo.png'),
    imageAssetToDataUrl('/assets/brand-welcome/Citraland_Logo.png'),
  ]);

  const statusLabel = escapeHtml(getReceiptStatusLabelId(receipt.status).toUpperCase());
  const eventName = escapeHtml(receipt.event_name || 'BCA × CitraLand Marathon 2026');
  const receiptNumber = escapeHtml(receipt.receipt_number || '-');
  const participantName = escapeHtml(receipt.participant_name || '-');
  const bibNumber = escapeHtml(receipt.bib_number || '-');
  const idCard = escapeHtml(receipt.recipient_id_card || 'Diverifikasi saat penyerahan');
  const handoverDate = escapeHtml(formatIndonesianDateTime(receipt.handover_date));
  const prizeName = escapeHtml(receipt.prize_name || '-');
  const prizeCat = escapeHtml(getPrizeCategoryLabelId(receipt.prize_category));
  const notesHtml = receipt.notes
    ? `<div class="note-box"><div class="lbl">Catatan / Keterangan:</div><div class="note-val">${escapeHtml(receipt.notes)}</div></div>`
    : '';
  const recipientSig = escapeHtml(receipt.recipient_signature || receipt.participant_name || '-');
  const staffSig = escapeHtml(receipt.authorized_staff || '-');

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Tanda Terima ${receiptNumber}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; font-family: "Inter", "Segoe UI", Arial, sans-serif; color: #0f172a; background: #ffffff; }
  .doc { max-width: 740px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; padding: 28px 32px; }
  .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; }
  .logo-badge { display: inline-flex; align-items: center; gap: 12px; background: #071b32; border: 1px solid #1b3654; padding: 8px 14px; border-radius: 6px; }
  .logo-badge img.bca { height: 28px; width: auto; }
  .logo-badge img.citra { height: 32px; width: auto; }
  .logo-badge .sep { color: #9bafc2; font-size: 14px; font-weight: 600; }
  .sub-brand { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; color: #475569; margin-top: 6px; text-transform: uppercase; }
  .num-wrap { text-align: right; }
  .num-lbl { font-size: 10px; font-weight: 700; color: #64748b; letter-spacing: 0.06em; text-transform: uppercase; }
  .num-val { font-size: 17px; font-weight: 900; font-family: monospace; color: #0f172a; margin: 2px 0; }
  .num-stat { font-size: 10px; font-weight: 700; color: #0f766e; }
  .title-block { text-align: center; margin-bottom: 18px; }
  .title-block h1 { font-size: 19px; font-weight: 900; margin: 0 0 4px; letter-spacing: 0.04em; text-transform: uppercase; }
  .title-block p { font-size: 11.5px; color: #475569; margin: 0; }
  .box { border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; margin-bottom: 14px; }
  .box-hd { background: #f1f5f9; border-bottom: 1px solid #cbd5e1; padding: 7px 14px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #1e293b; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; }
  .col { padding: 12px 14px; }
  .col + .col { border-left: 1px solid #cbd5e1; }
  .field + .field { margin-top: 10px; }
  .lbl { font-size: 10px; font-weight: 600; color: #64748b; text-transform: uppercase; display: block; margin-bottom: 2px; }
  .val { font-size: 12.5px; font-weight: 700; color: #0f172a; }
  .bib { font-size: 15px; font-weight: 900; font-family: monospace; color: #1e40af; }
  .prize { font-size: 15px; font-weight: 900; color: #0f172a; }
  .note-box { border-top: 1px solid #e2e8f0; padding: 10px 14px; }
  .note-val { font-size: 11.5px; font-style: italic; color: #334155; }
  .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 26px; margin-top: 22px; margin-bottom: 18px; }
  .sig-box { border: 1px dashed #94a3b8; border-radius: 8px; padding: 14px; text-align: center; }
  .sig-hd { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; margin: 0 0 46px; }
  .sig-name { border-bottom: 1px solid #94a3b8; padding-bottom: 4px; margin-bottom: 4px; font-size: 13px; font-weight: 700; }
  .sig-role { font-size: 10px; color: #64748b; }
  .footer { border-top: 1px solid #e2e8f0; padding-top: 10px; text-align: center; font-size: 10px; color: #64748b; }
</style>
</head>
<body>
  <div class="doc">
    <div class="header">
      <div>
        <div class="logo-badge">
          ${bcaSrc ? `<img class="bca" src="${bcaSrc}" alt="BCA" />` : '<span>BCA</span>'}
          <span class="sep">&times;</span>
          ${citraSrc ? `<img class="citra" src="${citraSrc}" alt="CitraLand" />` : '<span>CitraLand</span>'}
        </div>
        <div class="sub-brand">BCA &times; CITRALAND MARATHON 2026 &bull; DOKUMEN RESMI SERAH TERIMA</div>
      </div>
      <div class="num-wrap">
        <div class="num-lbl">Nomor Tanda Terima</div>
        <div class="num-val">${receiptNumber}</div>
        <div class="num-stat">STATUS: ${statusLabel}</div>
      </div>
    </div>
    <div class="title-block">
      <h1>TANDA TERIMA PENYERAHAN HADIAH</h1>
      <p>Dokumen resmi ini menyatakan bahwa hadiah kegiatan telah diserahkan dan diterima oleh pemenang yang sah.</p>
    </div>
    <div class="box">
      <div class="box-hd">Informasi Kegiatan</div>
      <div class="grid-2">
        <div class="col"><span class="lbl">Nama Kegiatan:</span><span class="val">${eventName}</span></div>
        <div class="col"><span class="lbl">Nomor Tanda Terima:</span><span class="val" style="font-family:monospace;">${receiptNumber}</span></div>
      </div>
    </div>
    <div class="box">
      <div class="box-hd">Data Penerima Hadiah</div>
      <div class="grid-2">
        <div class="col">
          <div class="field"><span class="lbl">Nama Penerima:</span><span class="val">${participantName}</span></div>
          <div class="field"><span class="lbl">Nomor Dada:</span><span class="bib">BIB #${bibNumber}</span></div>
        </div>
        <div class="col">
          <div class="field"><span class="lbl">Nomor Identitas (KTP / Paspor):</span><span class="val">${idCard}</span></div>
          <div class="field"><span class="lbl">Tanggal Penyerahan:</span><span class="val">${handoverDate}</span></div>
        </div>
      </div>
    </div>
    <div class="box">
      <div class="box-hd">Rincian Hadiah</div>
      <div class="grid-2">
        <div class="col"><span class="lbl">Nama Hadiah:</span><span class="prize">${prizeName}</span></div>
        <div class="col"><span class="lbl">Kategori Hadiah:</span><span class="val">${prizeCat}</span></div>
      </div>
      ${notesHtml}
    </div>
    <div class="sigs">
      <div class="sig-box">
        <div class="sig-hd">Penerima Hadiah</div>
        <div class="sig-name">${recipientSig}</div>
        <div class="sig-role">Tanda Tangan Penerima / Pemenang Sah</div>
      </div>
      <div class="sig-box">
        <div class="sig-hd">Petugas Penyerah</div>
        <div class="sig-name">${staffSig}</div>
        <div class="sig-role">Panitia BCA &times; CitraLand Marathon 2026</div>
      </div>
    </div>
    <div class="footer">
      Dokumen resmi diterbitkan oleh Panitia Penyelenggara BCA &times; CitraLand Marathon 2026. Dokumen ini sah tanpa mengurangi keabsahan pencatatan sistem undian resmi.
    </div>
  </div>
</body>
</html>`;

  const existing = document.getElementById('gbd-print-frame');
  if (existing) {
    existing.remove();
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'gbd-print-frame';
  iframe.setAttribute('aria-hidden', 'true');
  // Never use display:none (Chromium/WebView2 may skip print layout)
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!frameDoc) {
    iframe.remove();
    window.print();
    return;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  await new Promise<void>((resolve) => {
    const waitImgs = Array.from(frameDoc.images).map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((res) => {
            img.onload = () => res();
            img.onerror = () => res();
          })
    );
    void Promise.all(waitImgs).then(() => setTimeout(resolve, 60));
    setTimeout(resolve, 700);
  });

  try {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  } catch {
    window.print();
  } finally {
    setTimeout(() => {
      iframe.remove();
    }, 60000);
  }
}
