export type XlsxCellValue = string | number;

export interface XlsxSheetInput {
  name: string;
  headers: string[];
  rows: XlsxCellValue[][];
}

export interface ParsedSpreadsheetSheet {
  name: string;
  headers: string[];
  rows: string[][];
  imagesByRow?: Record<number, string>;
}

export type SpreadsheetFormat = 'xlsx' | 'xls-xml' | 'xls-html' | 'csv' | 'tsv';

export interface ParsedSpreadsheetResult {
  format: SpreadsheetFormat;
  sheets: ParsedSpreadsheetSheet[];
}

export function buildXlsxUint8Array(sheets: XlsxSheetInput[]): Promise<Uint8Array>;

export function parseUniversalSpreadsheet(
  input: Uint8Array | ArrayBuffer | string,
  filename?: string,
): Promise<ParsedSpreadsheetResult>;

export function parsePriceToCents(raw: unknown): number;
export function parseSpreadsheetPriceToCents(raw: unknown, columnName?: string): number;
