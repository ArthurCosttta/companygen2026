export type Cg1SchemaKind =
  | 'catalog'
  | 'brief-input'
  | 'proposal'
  | 'approved-brief'
  | 'manifest'
  | 'inspector-input'
  | 'delta'
  | 'repair-envelope'
  | 'publication'
  | 'whatsapp'
  | 'image-briefs'
  | 'catalog-enrichment';

export const CG1_SCHEMA_KINDS: readonly Cg1SchemaKind[];

export interface Cg1ValidationIssue {
  path: string;
  code: string;
  message: string;
}

export interface Cg1ValidationResult {
  ok: boolean;
  kind: Cg1SchemaKind | string;
  schemaFile?: string;
  errors: Cg1ValidationIssue[];
}

export function validateCg1Artifact(kind: Cg1SchemaKind | string, data: unknown): Cg1ValidationResult;
