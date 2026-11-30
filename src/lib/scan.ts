/** Extracts the station code from a scanned QR (full URL …/scan/<token> or a bare token / short code). */
export function codeFromScan(raw: string) {
  const s = raw.trim();
  const m = s.match(/\/scan\/([^/?#\s]+)/);
  return m ? m[1] : s.slice(0, 200);
}
