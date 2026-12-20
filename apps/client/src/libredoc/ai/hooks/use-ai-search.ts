// LibreDoc (AGPL-3.0).
export function useAiSearch(): any {
  return {
    data: undefined,
    isPending: false,
    mutate: () => {},
    reset: () => {},
    error: null,
    streamingAnswer: "",
    streamingSources: [],
    clearStreaming: () => {},
  };
}
