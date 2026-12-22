import { describe, expect, it } from 'vitest';
import { extractInviteCodeFromText, generateInviteQrDataUrl } from '../lib/qr';

describe('Dynamic code QR & deep-link parsing', () => {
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
    expect(extractInviteCodeFromText('chimecam://invite?code=AB34XY79')).toBe('AB34XY79');
  });

  it('generates a valid PNG data URL QR code for an 8-char invite code', async () => {
    const dataUrl = await generateInviteQrDataUrl('CHM8DEMO');
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(dataUrl.length).toBeGreaterThan(200);
  });
});
