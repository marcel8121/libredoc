// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Badge, Button, Group, Stack, Table, Text, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import api from "@/lib/api-client";

type LockedAccount = {
  userId: string;
  name: string | null;
  email: string | null;
  failures: number;
  locked: boolean;
  expiresInSeconds: number;
};

type Status = {
  limits: { ipPerMinute: number; lockAttempts: number; lockMinutes: number };
  accounts: LockedAccount[];
};

const KEY = ["login-guard-status"];

export function LoginGuardSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.post<Status>("/login-guard/status")).data,
    refetchInterval: 30_000,
  });

  if (!data) return null;

  const unlock = async (userId: string) => {
    try {
      await api.post("/login-guard/unlock", { userId });
      queryClient.invalidateQueries({ queryKey: KEY });
      notifications.show({ message: t("Account unlocked") });
    } catch (err: any) {
      notifications.show({
        message: t(err?.response?.data?.message ?? "Error"),
        color: "red",
      });
    }
  };

  const { lockAttempts, lockMinutes } = data.limits;

  return (
    <Stack gap="sm">
      <div>
        <Title order={4}>{t("Sign-in protection")}</Title>
        <Text size="sm" c="dimmed">
          {lockAttempts > 0
            ? t(
                "An account is locked for {{minutes}} minutes after {{attempts}} wrong passwords. This also applies to sign-ins from different networks.",
                { minutes: lockMinutes, attempts: lockAttempts },
              )
            : t("Account locking is turned off on this server.")}
        </Text>
      </div>
      {data.accounts.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t("No accounts with failed sign-in attempts.")}
        </Text>
      ) : (
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("Person")}</Table.Th>
              <Table.Th>{t("Failed attempts")}</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {data.accounts.map((a) => (
              <Table.Tr key={a.userId}>
                <Table.Td>
                  <Text size="sm">{a.name}</Text>
                  <Text size="xs" c="dimmed">
                    {a.email}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Group gap={6}>
                    <Text size="sm">{a.failures}</Text>
                    {a.locked && (
                      <Badge color="red" variant="light">
                        {t("Locked")}
                      </Badge>
                    )}
                  </Group>
                </Table.Td>
                <Table.Td ta="right">
                  <Button size="xs" variant="default" onClick={() => unlock(a.userId)}>
                    {t("Unlock")}
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}
