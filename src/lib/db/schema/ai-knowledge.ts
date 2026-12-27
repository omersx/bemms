import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { organizations } from './organizations';
import { users } from './users';

/**
 * Persisted AI Knowledge Base documents (uploaded PDF manuals and admin-authored docs).
 * Works alongside Git-tracked Markdown guides in `knowledge-base/`.
 */
export const aiKnowledgeDocuments = pgTable(
  'ai_knowledge_documents',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: uuid('organization_id').references(() => organizations.id),
    slug: text('slug').notNull().unique(),
    sourceType: text('source_type').notNull().default('pdf'),
    title: text('title').notNull(),
    category: text('category').notNull().default('manufacturer-manual'),
    equipmentTypes: jsonb('equipment_types').$type<string[]>().notNull().default([]),
    keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
    manufacturer: text('manufacturer'),
    modelNumber: text('model_number'),
    author: text('author').notNull().default('System Admin'),
    lastUpdated: text('last_updated').notNull().default(''),
    pageCount: integer('page_count'),
    indexMode: text('index_mode').notNull().default('toc_heuristic'),
    ingestionStatus: text('ingestion_status').notNull().default('ready'),
    ingestionWarning: text('ingestion_warning'),
    hasAiSummaries: boolean('has_ai_summaries').notNull().default(false),
    fileName: text('file_name'),
    fileSizeBytes: integer('file_size_bytes'),
    storageKey: text('storage_key'),
    rawContent: text('raw_content').notNull().default(''),
    createdByUserId: uuid('created_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    orgCategoryIdx: index('idx_ai_kb_docs_org_cat').on(t.organizationId, t.category),
  }),
);

/**
 * Hierarchical PageIndex-style tree nodes for a persisted knowledge base document.
 * Preserves parent-child relationships, page ranges, concise node summaries, and text content.
 */
export const aiKnowledgeNodes = pgTable(
  'ai_knowledge_nodes',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    documentId: uuid('document_id')
      .notNull()
      .references(() => aiKnowledgeDocuments.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    parentNodeId: text('parent_node_id'),
    orderIndex: integer('order_index').notNull(),
    depth: integer('depth').notNull().default(1),
    title: text('title').notNull(),
    headingPath: text('heading_path').notNull(),
    pageStart: integer('page_start'),
    pageEnd: integer('page_end'),
    summary: text('summary').notNull().default(''),
    content: text('content').notNull().default(''),
    wordCount: integer('word_count').notNull().default(0),
  },
  (t) => ({
    docOrderIdx: index('idx_ai_kb_nodes_doc_order').on(t.documentId, t.orderIndex),
  }),
);

export const aiKnowledgeDocumentsRelations = relations(aiKnowledgeDocuments, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [aiKnowledgeDocuments.organizationId],
    references: [organizations.id],
  }),
  createdByUser: one(users, {
    fields: [aiKnowledgeDocuments.createdByUserId],
    references: [users.id],
  }),
  nodes: many(aiKnowledgeNodes),
}));

export const aiKnowledgeNodesRelations = relations(aiKnowledgeNodes, ({ one }) => ({
  document: one(aiKnowledgeDocuments, {
    fields: [aiKnowledgeNodes.documentId],
    references: [aiKnowledgeDocuments.id],
  }),
}));
