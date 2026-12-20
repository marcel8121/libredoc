// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useEffect } from "react";
import { atom, useAtomValue, useSetAtom } from "jotai";

const printBlockReasonsAtom = atom<string[]>([]);

export function useDisablePrint(reason: string | null | undefined): void {
  const setReasons = useSetAtom(printBlockReasonsAtom);
  useEffect(() => {
    if (!reason) return;
    const style = document.createElement("style");
    style.textContent = "@media print { body { display: none !important; } }";
    document.head.appendChild(style);
    setReasons((prev) => [...prev, reason]);
    return () => {
      style.remove();
      setReasons((prev) => {
        const i = prev.indexOf(reason);
        return i === -1 ? prev : [...prev.slice(0, i), ...prev.slice(i + 1)];
      });
    };
  }, [reason, setReasons]);
}

export function usePrintBlockReason(): string | null {
  return useAtomValue(printBlockReasonsAtom)[0] ?? null;
}
