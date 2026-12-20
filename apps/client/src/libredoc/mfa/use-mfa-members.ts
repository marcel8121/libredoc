// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api-client";

export const MFA_MEMBERS_KEY = ["mfa-members"];

export function useMfaMembers(enabled: boolean) {
  const { data } = useQuery({
    queryKey: MFA_MEMBERS_KEY,
    enabled,
    queryFn: async () => {
      const req = await api.post<{ userIds: string[] }>("/mfa/members");
      return new Set(req.data.userIds);
    },
  });
  return data ?? new Set<string>();
}
