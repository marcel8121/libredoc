// LibreDoc (AGPL-3.0).
import { useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { getAiStatus } from "@/libredoc/ai/services/ai-service";

function useAiStatusQuery() {
  const workspace = useAtomValue(workspaceAtom);
  const generative = workspace?.settings?.ai?.generative === true;
  const chat = workspace?.settings?.ai?.chat === true;
  const { data } = useQuery({
    queryKey: ["libredoc-ai-status", generative, chat],
    queryFn: getAiStatus,
    enabled: generative || chat,
    staleTime: 60_000,
  });
  return { data, generative, chat };
}

export function useAiStatus() {
  const { data, generative } = useAiStatusQuery();
  return generative ? data : undefined;
}

export function useAiChatAllowed(): boolean {
  const { data, chat } = useAiStatusQuery();
  return chat && data?.chatReady === true;
}

export function useAiAssistantAllowed(): boolean {
  return useAiStatus()?.ready === true;
}

export function useAiChatStatus() {
  const { data, chat } = useAiStatusQuery();
  return chat ? data : undefined;
}
