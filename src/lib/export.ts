// CSV / Excel / PDF export helpers. Heavy libraries are loaded on demand.
export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}
export function exportCsv(rows: Record<string, unknown>[], filename: string) {
  // BOM so Excel opens Arabic/Hebrew correctly
  downloadBlob(new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' }), filename);
}
export async function exportXlsx(sheets: Record<string, Record<string, unknown>[]>, filename: string) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name.slice(0, 31));
  XLSX.writeFile(wb, filename);
}
/** Parse CSV or Excel into row objects (header row → keys, lower-cased). */
export async function parseSpreadsheet(file: File): Promise<Record<string, string>[]> {
  const norm = (rows: Record<string, unknown>[]) =>
    rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toLowerCase().replace(/\s+/g, '_'), String(v ?? '').trim()])));
  if (/\.csv$/i.test(file.name)) {
    const Papa = (await import('papaparse')).default;
    const text = await file.text();
    return norm(Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: true }).data);
  }
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer());
  return norm(XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]));
}
/**
 * Render DOM pages to a PDF. The browser draws the text, so Arabic, Hebrew and
 * English all render correctly (shaping + RTL) without embedding fonts.
 */
export async function elementsToPdf(pages: HTMLElement[], filename: string, orientation: 'portrait' | 'landscape' = 'portrait') {
  const [{ jsPDF }, html2canvas] = await Promise.all([import('jspdf'), import('html2canvas').then((m) => m.default)]);
  await document.fonts?.ready;
  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
  for (let i = 0; i < pages.length; i++) {
    const canvas = await html2canvas(pages[i], { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false });
    const img = canvas.toDataURL('image/jpeg', 0.92);
    const ratio = Math.min(W / canvas.width, H / canvas.height);
    const w = canvas.width * ratio, h = canvas.height * ratio;
    if (i > 0) pdf.addPage();
    pdf.addImage(img, 'JPEG', (W - w) / 2, (H - h) / 2, w, h);
  }
  pdf.save(filename);
}
