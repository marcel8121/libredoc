// LibreDoc (AGPL-3.0).
import { useAtomValue } from "jotai";
import { entitlementAtom } from "@/ee/entitlement/entitlement-atom";

export function useHasFeature(feature: string): boolean {
  const entitlements = useAtomValue(entitlementAtom);
  return entitlements?.features?.includes(feature) ?? false;
}
