// LibreDoc (AGPL-3.0).
import { Alert } from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getMailAvailable } from "./mail-service";

export function MailUnavailableNotice() {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ["libredoc-mail-available"],
    queryFn: getMailAvailable,
    staleTime: 5 * 60_000,
  });
  if (!data || data.available) return null;
  return (
    <Alert color="yellow" icon={<IconInfoCircle size={16} />} role="note">
      {t(
        "This server does not send e-mails. The settings below have no effect; notifications still appear in the application.",
      )}
    </Alert>
  );
}
