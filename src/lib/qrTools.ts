import QRCode from 'qrcode';
import type { RosterStudent } from '../types/app';

export interface ParsedQrPass {
  version: string;
  studentId: string;
  token: string;
  raw: string;
}

/**
 * Generates a deterministic verification checksum token using Web Crypto SHA-256
 * (identification only — never carries payment authorization or balances).
 */
export async function buildQrPassPayload(studentId: string, uid: string): Promise<string> {
  const input = `MSUTCTO-ID:${studentId}:${uid}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    const hex = Array.from(new Uint8Array(digest))
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    return `MSUTCTO-ID|v1|${studentId}|${hex}`;
  }
  return `MSUTCTO-ID|v1|${studentId}|TCTO2026`;
}

export function parseQrPassPayload(rawText: string): ParsedQrPass | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('MSUTCTO-ID|')) {
    const parts = trimmed.split('|');
    if (parts.length >= 4 && parts[2]) {
      return {
        version: parts[1],
        studentId: parts[2].trim(),
        token: parts[3].trim(),
        raw: trimmed,
      };
    }
  }

  // Fallback for direct student ID input during manual counter lookup
  if (/^[0-9]{4}-[0-9]{4,6}$/.test(trimmed) || /^[a-zA-Z0-9_\-]{4,32}$/.test(trimmed)) {
    return {
      version: 'manual',
      studentId: trimmed,
      token: '',
      raw: trimmed,
    };
  }

  return null;
}

export function verifyStudentFromQr(
  rawText: string,
  roster: RosterStudent[]
): { student: RosterStudent | null; parsed: ParsedQrPass | null; error?: string } {
  const parsed = parseQrPassPayload(rawText);
  if (!parsed) {
    return {
      student: null,
      parsed: null,
      error: 'Unrecognized QR format. Expecting an official MSU-TCTO Student Identification Pass.',
    };
  }

  const matched = roster.find(
    (s) => s.studentId.toLowerCase() === parsed.studentId.toLowerCase() || s.qrPassCode === parsed.raw
  );

  if (!matched) {
    return {
      student: null,
      parsed,
      error: `Student ID "${parsed.studentId}" was not found in the preloaded campus roster.`,
    };
  }

  if (parsed.version === 'v1' && matched.qrPassCode && matched.qrPassCode !== parsed.raw) {
    // Allow studentId match only if qrPassCode matches or manual fallback
    const expectedParts = matched.qrPassCode.split('|');
    if (expectedParts.length >= 4 && expectedParts[3] !== parsed.token) {
      return {
        student: null,
        parsed,
        error: 'QR verification token mismatch. Ask the student to refresh their Digital ID Pass.',
      };
    }
  }

  return { student: matched, parsed };
}

export async function renderQrDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: 320,
    margin: 2,
    color: {
      dark: '#03045E',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}
