import QRCode from 'qrcode';

export function buildInviteDeepLink(code: string): string {
  const normalized = code.trim().toUpperCase();
  if (typeof window !== 'undefined' && window.location?.origin) {
    const rawBase = import.meta.env.BASE_URL || '/';
    const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    return `${window.location.origin}${base}?invite=${encodeURIComponent(normalized)}`;
  }
  return `chimecam://invite?code=${encodeURIComponent(normalized)}`;
}

export async function generateInviteQrDataUrl(code: string): Promise<string> {
  const url = buildInviteDeepLink(code);
  return QRCode.toDataURL(url, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1D1916',
      light: '#FAF7F2',
    },
  });
}

export function extractInviteCodeFromText(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/[?&](?:invite|code)=([A-Za-z0-9]{8})/i);
  if (match) {
    return match[1].toUpperCase();
  }
  return trimmed.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
}
