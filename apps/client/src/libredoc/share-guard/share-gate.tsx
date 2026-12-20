// LibreDoc (AGPL-3.0).
import { useState } from "react";
import { Alert, Button, Center, Group, PasswordInput, Stack, Text, Title } from "@mantine/core";
import { IconClockOff, IconLock } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ShareGateReason, unlockShare } from "./share-guard-service";

export default function ShareGate({ reason }: { reason: ShareGateReason }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (reason.kind === "expired") {
    return (
      <Center py={80}>
        <Stack align="center" gap="xs">
          <IconClockOff size={40} stroke={1.5} />
          <Title order={3}>{t("This link has expired")}</Title>
          <Text c="dimmed" ta="center">
            {t("Ask the person who sent you the link for a new one.")}
          </Text>
        </Stack>
      </Center>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    const result = await unlockShare(reason.shareId, password);
    if (result.ok) {
      setPassword("");
      await queryClient.resetQueries();
    } else {
      setError(
        result.status === 429
          ? t("Too many wrong passwords. Please try again later.")
          : result.status === 410
            ? t("This link has expired")
            : t("The password is wrong."),
      );
    }
    setBusy(false);
  };

  return (
    <Center py={80}>
      <form onSubmit={submit} style={{ width: 340, maxWidth: "100%" }}>
        <Stack gap="sm">
          <Group justify="center">
            <IconLock size={40} stroke={1.5} />
          </Group>
          <Title order={3} ta="center">
            {t("This page is protected")}
          </Title>
          <Text c="dimmed" ta="center" size="sm">
            {t("Enter the password you received with the link.")}
          </Text>
          <PasswordInput
            data-autofocus
            autoFocus
            aria-label={t("Password")}
            placeholder={t("Password")}
            value={password}
            autoComplete="off"
            onChange={(e) => setPassword(e.currentTarget.value)}
          />
          {error && (
            <Alert color="red" variant="light" p="xs">
              {error}
            </Alert>
          )}
          <Button type="submit" loading={busy} disabled={!password}>
            {t("Open page")}
          </Button>
        </Stack>
      </form>
    </Center>
  );
}
