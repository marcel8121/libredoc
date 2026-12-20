// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { useSpaceQuery } from "@/features/space/queries/space-query.ts";

export function useExportDisabled(spaceIdOrSlug?: string | null): {
  exportDisabled: boolean;
  exportDisabledLabel: string | null;
} {
  const { t } = useTranslation();
  const workspace = useAtomValue(workspaceAtom);
  const { data: space } = useSpaceQuery(spaceIdOrSlug ?? "");
  if (workspace?.settings?.export?.disabled === true) {
    return {
      exportDisabled: true,
      exportDisabledLabel: t("Export has been disabled by an administrator"),
    };
  }
  if (spaceIdOrSlug && space?.settings?.export?.disabled === true) {
    return {
      exportDisabled: true,
      exportDisabledLabel: t("Export is disabled in this space"),
    };
  }
  return { exportDisabled: false, exportDisabledLabel: null };
}
