import type { NumberedPage } from '@/core/index.js';

export enum AiChatScope {
  CUSTOMER = 'CUSTOMER',
  ADMIN = 'ADMIN',
}

export const ADMIN_SESSION_DOMAINS = [
  'ops-all',
  'ops-orders',
  'ops-inventory',
  'ops-analytics',
] as const;

export type AdminSessionDomain = (typeof ADMIN_SESSION_DOMAINS)[number];

export interface AiChatSessionSummary {
  id: string;
  scope: AiChatScope;
  domain: string | null;
  title: string;
  lastMessagePreview: string | null;
  messageCount: number;
  lastActiveAt: string;
  createdAt: string;
}

export interface AiChatSessionOwnerRecord {
  id: string;
  userId: string;
  scope: AiChatScope;
}

export interface RecordAiChatTurnInput {
  sessionId: string;
  userId: string;
  scope: AiChatScope;
  domain?: AdminSessionDomain | null;
  prompt: string;
}

export interface ListAiChatSessionsCriteria {
  userId: string;
  scope: AiChatScope;
  domain?: AdminSessionDomain;
  q?: string;
  page?: number;
  limit?: number;
}

export interface ArchiveAiChatSessionCriteria {
  sessionId: string;
  userId: string;
  scope: AiChatScope;
}

export interface RenameAiChatSessionCriteria {
  sessionId: string;
  userId: string;
  scope: AiChatScope;
  title: string;
}

export const AI_CHAT_SESSION_REPOSITORY = Symbol('AI_CHAT_SESSION_REPOSITORY');

export interface IAiChatSessionRepository {
  upsertTurn(
    input: RecordAiChatTurnInput & {
      title: string;
      lastMessagePreview: string | null;
    },
  ): Promise<void>;
  findOwnerById(sessionId: string): Promise<AiChatSessionOwnerRecord | null>;
  listByUser(
    criteria: ListAiChatSessionsCriteria,
  ): Promise<NumberedPage<AiChatSessionSummary>>;
  renameByUser(
    criteria: RenameAiChatSessionCriteria,
  ): Promise<AiChatSessionSummary | null>;
  archiveByUser(criteria: ArchiveAiChatSessionCriteria): Promise<boolean>;
}

const DEFAULT_SESSION_TITLE = 'Cuộc trò chuyện mới';
const MAX_TITLE_LENGTH = 80;
const MAX_PREVIEW_LENGTH = 160;

function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export function buildAiSessionTitle(prompt: string): string {
  const clean = collapseWhitespace(prompt);
  return clean ? truncateText(clean, MAX_TITLE_LENGTH) : DEFAULT_SESSION_TITLE;
}

export function buildAiMessagePreview(prompt: string): string | null {
  const clean = collapseWhitespace(prompt);
  return clean ? truncateText(clean, MAX_PREVIEW_LENGTH) : null;
}
