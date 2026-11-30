import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QrScanner from 'qr-scanner';
import { useI18n } from '../../lib/i18n';
import { codeFromScan } from '../../lib/scan';
import { Button, Card, Field, InfoBox, Input } from '../../components/ui';


export default function Scan() {
  const { t } = useI18n();
  const nav = useNavigate();
  const video = useRef<HTMLVideoElement>(null);
  const scanner = useRef<QrScanner | null>(null);
  const [state, setState] = useState<'starting' | 'scanning' | 'denied' | 'unavailable' | 'error'>('starting');
  const [cams, setCams] = useState<QrScanner.Camera[]>([]);
  const [camIdx, setCamIdx] = useState(0);
  const [torch, setTorch] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [manual, setManual] = useState('');
  const done = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices) { setState('unavailable'); return; }
      if (!(await QrScanner.hasCamera())) { setState('unavailable'); return; }
      const s = new QrScanner(video.current!, (res) => {
        if (done.current) return;
        done.current = true;
        navigator.vibrate?.(80);
        s.stop();
        nav(`/s/station/${encodeURIComponent(codeFromScan(res.data))}`);
      }, { preferredCamera: 'environment', highlightScanRegion: true, highlightCodeOutline: true, maxScansPerSecond: 8, returnDetailedScanResult: true });
      scanner.current = s;
      try {
        await s.start();
        if (cancelled) { s.destroy(); return; }
        setState('scanning');
        setHasTorch(await s.hasFlash());
        QrScanner.listCameras(true).then(setCams).catch(() => {});
      } catch (e) {
        const msg = String((e as Error)?.name ?? e);
        setState(/NotAllowed|Permission|denied/i.test(msg) ? 'denied' : /NotFound|no camera/i.test(msg) ? 'unavailable' : 'error');
      }
    })();
    return () => { cancelled = true; scanner.current?.destroy(); scanner.current = null; };
  }, [nav]);

  async function switchCam() {
    if (!scanner.current || cams.length < 2) return;
    const next = (camIdx + 1) % cams.length;
    setCamIdx(next);
    await scanner.current.setCamera(cams[next].id);
    setHasTorch(await scanner.current.hasFlash());
  }

  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-bold">{t('scan_title')}</h1><p className="text-sm text-slate-600">{t('scan_instructions')}</p></div>
      <div className="relative aspect-square w-full overflow-hidden rounded-3xl bg-navy-950 shadow-passport">
        <video ref={video} className="h-full w-full object-cover" muted playsInline />
        {state !== 'scanning' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
            <span className="text-5xl" aria-hidden>{state === 'starting' ? '📷' : '🚫'}</span>
            <p>{state === 'starting' ? t('camera_starting') : state === 'denied' ? t('camera_denied') : state === 'unavailable' ? t('camera_unavailable') : t('camera_error')}</p>
          </div>
        )}
        {state === 'scanning' && (
          <div className="absolute inset-x-0 bottom-3 flex justify-center gap-2">
            {cams.length > 1 && <Button size="sm" variant="outline" onClick={switchCam}>🔄 {t('switch_camera')}</Button>}
            {hasTorch && <Button size="sm" variant="outline" onClick={async () => { await scanner.current?.toggleFlash(); setTorch(!torch); }}>🔦 {t('torch')}</Button>}
          </div>
        )}
      </div>
      {!window.isSecureContext && <InfoBox tone="warn">{t('scan_tip_https')}</InfoBox>}
      <Card className="p-4">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) nav(`/s/station/${encodeURIComponent(manual.trim().toUpperCase())}`); }}>
          <Field label={t('manual_code')} hint={t('manual_code_hint')}>
            <Input dir="ltr" inputMode="text" autoCapitalize="characters" maxLength={64} placeholder="ABC123" className="text-center font-mono text-xl tracking-[0.3em]"
              value={manual} onChange={(e) => setManual(e.target.value.toUpperCase().replace(/\s/g, ''))} />
          </Field>
          <Button variant="turq" className="w-full" disabled={manual.trim().length < 4}>{t('enter_code')}</Button>
        </form>
      </Card>
    </div>
  );
}
