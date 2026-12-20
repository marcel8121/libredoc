// LibreDoc (AGPL-3.0).
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api-client";
import type { IEntitlements } from "./entitlement-atom";

export function useEntitlements() {
  return useQuery<IEntitlements>({
    queryKey: ["entitlements"],
    queryFn: async () => (await api.post<IEntitlements>("/workspace/entitlements")).data,
    staleTime: 5 * 60 * 1000,
  });
}
