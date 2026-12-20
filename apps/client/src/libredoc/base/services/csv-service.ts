// LibreDoc (AGPL-3.0).
import api from "@/lib/api-client";

export const CSV_MAX_BYTES = 5 * 1024 * 1024;

export type CsvDelimiter = "semicolon" | "comma";

export interface CsvImportResult {
  id: string;
  slugId: string;
  spaceId: string;
  rows: number;
  columns: number;
  skippedRows: number;
  truncatedRows: boolean;
  truncatedColumns: boolean;
}

export function csvFileName(title: string | null | undefined, fallback = "base"): string {
  const clean = (title ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return `${clean || fallback}.csv`;
}

export async function exportBaseCsv(pageId: string, delimiter: CsvDelimiter): Promise<Blob> {
  const req = await api.post("/bases/export-csv", { pageId, delimiter }, { responseType: "blob" });
  return req.data as Blob;
}

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importBaseCsv(file: File, target: { spaceId: string; parentPageId?: string }): Promise<CsvImportResult> {
  const formData = new FormData();
  formData.append("spaceId", target.spaceId);
  if (target.parentPageId) formData.append("parentPageId", target.parentPageId);
  formData.append("file", file);
  const req = await api.post<CsvImportResult>("/bases/import-csv", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return req.data;
}
