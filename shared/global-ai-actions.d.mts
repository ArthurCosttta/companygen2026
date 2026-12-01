export interface GlobalAiActionCatalogEntry {
  id: string;
  category: 'catalogo' | 'vitrine' | 'whatsapp' | 'sistema';
  label: string;
  description: string;
  scriptLabel: string;
  costLabel: string;
  promptTemplate: string;
}

export declare const GLOBAL_AI_ACTION_CATALOG: ReadonlyArray<GlobalAiActionCatalogEntry>;
export declare function buildGlobalAiSystemPrompt(): string;
