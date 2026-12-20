// LibreDoc (AGPL-3.0).
import { Menu, Text } from "@mantine/core";
import { IconDeviceDesktopOff } from "@tabler/icons-react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import api from "@/lib/api-client";
import { userAtom } from "@/features/user/atoms/current-user-atom.ts";

interface Props {
  userId: string;
  name: string;
  disabled?: boolean;
}

export async function endMemberSessions(userId: string): Promise<{ revoked: number }> {
  const req = await api.post<{ revoked: number }>("/session-admin/revoke-user", { userId });
  return req.data;
}

export function EndMemberSessionsItem({ userId, name, disabled }: Props) {
  const { t } = useTranslation();
  const me = useAtomValue(userAtom);
  if (me?.id === userId) return null;

  const open = () =>
    modals.openConfirmModal({
      title: t("End all sessions"),
      centered: true,
      children: (
        <Text size="sm">
          {t(
            "{{name}} is signed out on all devices and has to sign in again. The account stays active.",
            { name },
          )}
        </Text>
      ),
      labels: { confirm: t("End sessions"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          const res = await endMemberSessions(userId);
          notifications.show({ message: t("{{count}} session(s) ended", { count: res.revoked }) });
        } catch (err: any) {
          const m = err?.response?.data?.message;
          notifications.show({ message: t((Array.isArray(m) ? m[0] : m) ?? "Error"), color: "red" });
        }
      },
    });

  return (
    <Menu.Item onClick={open} leftSection={<IconDeviceDesktopOff size={16} />} disabled={disabled}>
      {t("End all sessions")}
    </Menu.Item>
  );
}
