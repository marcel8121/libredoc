import { useEffect, useState } from "react";
import { Button, Group, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  endOfDayIso,
  getShareGuardSettings,
  toDayInput,
  updateShareGuard,
} from "./share-guard-service";

const PASSWORD_MIN_LENGTH = 8;

function errorText(err: unknown): string | undefined {
  const m = (err as any)?.response?.data?.message;
  return Array.isArray(m) ? m[0] : m;
}

export default function ShareGuardOptions({
  shareId,
  readOnly,
}: {
  shareId: string;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = ["libredoc-share-guard", shareId];
  const { data } = useQuery({
    queryKey,
    queryFn: () => getShareGuardSettings(shareId),
    enabled: !!shareId,
    retry: false,
  });

  const [day, setDay] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDay(toDayInput(data?.expiresAt));
    setPassword("");
  }, [data?.expiresAt, data?.hasPassword, shareId]);

  if (!data) return null;

  const today = toDayInput(new Date().toISOString());
  const maxDay =
    data.maxExpiryDays > 0
      ? toDayInput(new Date(Date.now() + data.maxExpiryDays * 86_400_000).toISOString())
      : undefined;
  const expired = !!data.expiresAt && new Date(data.expiresAt).getTime() <= Date.now();
  const expiryChanged = day !== toDayInput(data.expiresAt);
  const passwordTooShort = password.length > 0 && password.length < PASSWORD_MIN_LENGTH;

  const run = async (body: { expiresAt?: string | null; password?: string | null }, ok: string) => {
    setBusy(true);
    try {
      const res = await updateShareGuard({ shareId, ...body });
      queryClient.setQueryData(queryKey, res);
      notifications.show({ message: t(ok) });
    } catch (err) {
      notifications.show({ message: t(errorText(err) ?? "Error"), color: "red" });
    } finally {
      setBusy(false);
    }
  };

  const savePassword = () => run({ password }, "Password saved");

  return (
    <Stack gap="xs" mt="sm">
      <TextInput
        type="date"
        size="xs"
        label={t("Link expires on")}
        description={
          expired
            ? t("This link has expired and is no longer reachable.")
            : t("Empty: the link works until you remove it. It ends at the end of the day.")
        }
        error={expired ? true : undefined}
        value={day}
        min={today}
        max={maxDay}
        disabled={readOnly || busy}
        onChange={(e) => setDay(e.currentTarget.value)}
      />
      {data.maxExpiryDays > 0 && (
        <Text size="xs" c="dimmed">
          {t("The administrator limits the duration to {{days}} days.", { days: data.maxExpiryDays })}
        </Text>
      )}
      {expiryChanged && (
        <Group gap="xs">
          <Button
            size="compact-xs"
            loading={busy}
            disabled={readOnly || (!!day && day < today)}
            onClick={() =>
              run({ expiresAt: day ? endOfDayIso(day) : null }, "Expiry saved")
            }
          >
            {t("Save")}
          </Button>
          <Button size="compact-xs" variant="default" onClick={() => setDay(toDayInput(data.expiresAt))}>
            {t("Cancel")}
          </Button>
        </Group>
      )}

      <PasswordInput
        size="xs"
        label={t("Password")}
        description={
          data.hasPassword
            ? t("A password is set. Enter a new one to change it.")
            : t("Visitors must enter this password before they can read the page.")
        }
        placeholder={data.hasPassword ? t("Unchanged") : ""}
        value={password}
        error={passwordTooShort ? t("At least {{count}} characters", { count: PASSWORD_MIN_LENGTH }) : undefined}
        disabled={readOnly || busy}
        autoComplete="new-password"
        onChange={(e) => setPassword(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && password.length >= PASSWORD_MIN_LENGTH) savePassword();
        }}
      />
      <Group gap="xs">
        {password.length > 0 && (
          <Button
            size="compact-xs"
            loading={busy}
            disabled={readOnly || passwordTooShort}
            onClick={savePassword}
          >
            {data.hasPassword ? t("Change password") : t("Set password")}
          </Button>
        )}
        {data.hasPassword && (
          <Button
            size="compact-xs"
            variant="default"
            loading={busy}
            disabled={readOnly}
            onClick={() => run({ password: null }, "Password removed")}
          >
            {t("Remove password")}
          </Button>
        )}
      </Group>
    </Stack>
  );
}
