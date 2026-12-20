// LibreDoc (AGPL-3.0).
import api from "@/lib/api-client";

export async function fetchSubjectReport(userId: string): Promise<Record<string, unknown>> {
  const req = await api.post<Record<string, unknown>>("/privacy/subject-report", { userId });
  return req.data;
}

export function reportFileName(userId: string, now: Date = new Date()): string {
  const id = userId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 36);
  return `subject-report-${id}-${now.toISOString().slice(0, 10)}.json`;
}

export function saveJson(data: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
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
