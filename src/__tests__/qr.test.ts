import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInviteDeepLink,
  extractInviteCodeFromText,
  generateInviteQrDataUrl,
} from '../lib/qr';

describe('Dynamic code QR & deep-link parsing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('extracts 8-char normalized invite codes from raw text, spaced codes, and URLs', () => {
    expect(extractInviteCodeFromText('chm8-demo')).toBe('CHM8DEMO');
    expect(extractInviteCodeFromText('  AB34 · XY79  ')).toBe('AB34XY79');
    expect(
      extractInviteCodeFromText('https://chimecam.vercel.app/?invite=chm8demo&foo=bar'),
    ).toBe('CHM8DEMO');
    expect(
      extractInviteCodeFromText(
        'https://chime-cam-git-feature-very-long-preview-branch-name.vercel.app/?invite=CHM8DEMO',
      ),
    ).toBe('CHM8DEMO');
    expect(
      extractInviteCodeFromText('https://haoranyoung09-sys.github.io/chime-cam/?invite=CHM8DEMO'),
    ).toBe('CHM8DEMO');
    expect(extractInviteCodeFromText('chimecam://invite?code=AB34XY79')).toBe('AB34XY79');
  });

  it('builds deep links using window origin and Vite BASE_URL', () => {
    vi.stubGlobal('window', {
      location: { origin: 'https://haoranyoung09-sys.github.io' },
    });
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    expect(buildInviteDeepLink('chm8demo')).toBe(
      `https://haoranyoung09-sys.github.io${base}?invite=CHM8DEMO`,
    );
  });

  it('generates a valid PNG data URL QR code for an 8-char invite code', async () => {
    const dataUrl = await generateInviteQrDataUrl('CHM8DEMO');
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(dataUrl.length).toBeGreaterThan(200);
  });
});
