import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** A QR code rendered locally in the browser (no external service sees the value). */
export default function QR({ value, size = 200 }: { value: string; size?: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' }).then((url) => live && setSrc(url)).catch(() => {});
    return () => { live = false; };
  }, [value, size]);
  return <span className="inline-block rounded-2xl bg-white p-3" style={{ width: size + 24, height: size + 24 }}>{src && <img src={src} alt="QR code" width={size} height={size} />}</span>;
}
