// LibreDoc (AGPL-3.0).
import { useTranslation } from "react-i18next";

export function useUpgradeLabel(): string {
  const { t } = useTranslation();
  return t("Not available in this installation");
}
