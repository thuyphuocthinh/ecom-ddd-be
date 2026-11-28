import type {
  KnowledgeAudience,
  KnowledgeCategory,
  KnowledgeSourceType,
} from '@prisma/client';

export const KNOWLEDGE_TOOL_PORT = Symbol('KNOWLEDGE_TOOL_PORT');

export interface McpSearchHelpDocsInput {
  query: string;
  allowedAudiences: readonly KnowledgeAudience[];
  category?: KnowledgeCategory;
  limit: number;
}

export interface McpHelpDocChunkView {
  slug: string;
  title: string;
  heading: string;
  category: KnowledgeCategory;
  sourceType: KnowledgeSourceType;
  content: string;
  score: number;
}

export interface McpSearchHelpDocsResult {
  query: string;
  hits: McpHelpDocChunkView[];
}

export interface IKnowledgeToolPort {
  searchHelpDocs(
    input: McpSearchHelpDocsInput,
  ): Promise<McpSearchHelpDocsResult>;
}
