// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Menu, Text } from "@mantine/core";
import { IconShieldOff } from "@tabler/icons-react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { errorMessage, resetMemberMfa } from "../mfa-service";
import { useQueryClient } from "@tanstack/react-query";
import { MFA_MEMBERS_KEY } from "../use-mfa-members";

interface Props {
  userId: string;
  name: string;
  disabled?: boolean;
}

export function ResetMemberMfaItem({ userId, name, disabled }: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const open = () =>
    modals.openConfirmModal({
      title: t("Reset two-factor authentication"),
      centered: true,
      children: (
        <Text size="sm">
          {t(
            "{{name}} can then sign in with just their password and set up two-factor authentication again.",
            { name },
          )}
        </Text>
      ),
      labels: { confirm: t("Reset"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await resetMemberMfa(userId);
          queryClient.invalidateQueries({ queryKey: MFA_MEMBERS_KEY });
          notifications.show({ message: t("Two-factor authentication has been reset") });
        } catch (err) {
          notifications.show({
            message: t(errorMessage(err, "Error")),
            color: "red",
          });
        }
      },
    });

  return (
    <Menu.Item onClick={open} leftSection={<IconShieldOff size={16} />} disabled={disabled}>
      {t("Reset 2FA")}
    </Menu.Item>
  );
}
