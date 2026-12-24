import QRCode from 'qrcode';

const qrCache = new Map<string, string>();

export async function generateQrDataUrl(value: string, width = 320): Promise<string> {
  const key = `${value}::${width}`;
  const cached = qrCache.get(key);
  if (cached) return cached;

  const url = await QRCode.toDataURL(value, {
    width,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
  qrCache.set(key, url);
  return url;
}
