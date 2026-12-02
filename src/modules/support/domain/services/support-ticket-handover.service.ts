import { AiTranscriptRole } from '../support-ticket.enums.js';

const MAX_HANDOVER_SUMMARY_CHARS = 2500;
const MAX_TRANSCRIPT_MESSAGES = 8;
const MAX_LINE_CHARS = 280;

export interface AiTranscriptSnippet {
  role: AiTranscriptRole;
  content: string;
}

/** Tạo mã phiếu dễ đọc cho khách & CSKH (VD: TK-4K9A2B) từ Snowflake ID. */
export function buildSupportTicketCode(snowflakeId: string): string {
  const encoded = BigInt(snowflakeId).toString(36).toUpperCase();
  const suffix = encoded.slice(-6).padStart(6, '0');
  return `TK-${suffix}`;
}

/** Chuẩn hóa tóm tắt hội thoại AI bàn giao cho nhân viên CSKH. */
export function buildAiHandoverSummary(input: {
  manualSummary?: string;
  transcript?: readonly AiTranscriptSnippet[];
}): string | null {
  const manual = input.manualSummary?.trim();
  if (manual) {
    return manual.slice(0, MAX_HANDOVER_SUMMARY_CHARS);
  }

  const lines = (input.transcript ?? [])
    .slice(-MAX_TRANSCRIPT_MESSAGES)
    .map((m) => {
      const text = m.content.replace(/\s+/g, ' ').trim();
      if (!text) return null;
      const prefix = m.role === AiTranscriptRole.USER ? 'Khách' : 'AI';
      const clipped =
        text.length > MAX_LINE_CHARS
          ? `${text.slice(0, MAX_LINE_CHARS)}…`
          : text;
      return `${prefix}: ${clipped}`;
    })
    .filter((line): line is string => line !== null);

  if (lines.length === 0) return null;
  return lines.join('\n').slice(0, MAX_HANDOVER_SUMMARY_CHARS);
}
