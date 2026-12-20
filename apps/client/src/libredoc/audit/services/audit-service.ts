// LibreDoc (AGPL-3.0).
import api from "@/lib/api-client";

export async function getAuditLogs(params?: Record<string, unknown>) {
  return (await api.post("/audit-logs", { limit: 50, ...params })).data;
}
