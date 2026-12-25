import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Group,
  PasswordInput,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconInfoCircle } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import useUserRole from "@/hooks/use-user-role.tsx";
import {
  MailEncryption,
  MailForm,
  MailStatus,
  MailWarning,
  TestMailResult,
  getMailStatus,
  removeMailSettings,
  sendTestMail,
  updateMailSettings,
} from "../mail-service";

export const WARNINGS: Record<MailWarning, { color: string; text: string }> = {
  "log-driver": {
    color: "yellow",
    text: "No e-mails are sent. Without a mail server, “Forgot password” and invitations do not arrive and e-mail notifications are dropped (notifications in the application still work). Enter your mail server below.",
  },
  "external-provider": {
    color: "orange",
    text: "E-mails are sent through an external service (Postmark, outside your network). Mail content and addresses leave your infrastructure. Use your own mail server (MAIL_DRIVER=smtp) unless data protection allows this.",
  },
  "no-host": { color: "red", text: "The address of the mail server is missing (SMTP_HOST)." },
  "no-from-address": { color: "red", text: "The sender address is missing (MAIL_FROM_ADDRESS)." },
  "tls-disabled": {
    color: "red",
    text: "Encryption is turned off (SMTP_IGNORETLS=true). Passwords and mail content travel unencrypted. Turn it off only in a closed test network.",
  },
  "tls-optional": {
    color: "orange",
    text: "Encryption is optional (SMTP_REQUIRETLS=false): if the mail server offers no STARTTLS, mails are sent unencrypted. Remove the setting to require encryption.",
  },
  "no-credentials": {
    color: "blue",
    text: "No user name and password are set. That is fine for a relay in the closed internal network.",
  },
};

const TEST_REASON: Record<string, string> = {
  "not-configured": "The mail server is not configured completely.",
  "recipient-blocked": "Your e-mail domain is blocked for sending (MAIL_BLOCKED_RECIPIENT_DOMAINS).",
  failed: "The mail server did not accept the e-mail.",
};

const TEST_HINT: Record<string, string> = {
  auth: "The mail server rejected the user name or password.",
  connection: "The mail server cannot be reached. Check the server name, the port and the firewall.",
  certificate: "The certificate of the mail server is not trusted or does not match the server name.",
  encryption: "No encrypted connection could be set up. Check the encryption type and the port.",
  address: "The mail server rejected the sender or recipient address.",
};

const DEFAULT_PORT: Record<MailEncryption, number> = { starttls: 587, tls: 465 };

const errorText = (err: any): string | undefined => {
  const m = err?.response?.data?.message;
  return Array.isArray(m) ? m[0] : m;
};

function MailServerForm({
  status,
  onSaved,
  onDirty,
}: {
  status: MailStatus;
  onSaved: (next: MailStatus) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const locked = status.managedByServer;
  const saved: MailForm = status.settings;
  const initial = () => ({
    host: saved.host,
    port: String(saved.port ?? DEFAULT_PORT[saved.encryption]),
    encryption: saved.encryption,
    username: saved.username,
    password: "",
    fromAddress: saved.fromAddress,
    fromName: saved.fromName,
  });
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial());

  useEffect(() => {
    setForm(initial());
  }, [JSON.stringify(saved)]);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty]);

  const patch = (values: Partial<typeof form>) => setForm((f) => ({ ...f, ...values }));
  const field = (key: keyof typeof form) => ({
    value: form[key],
    disabled: locked,
    onChange: (e: { currentTarget: { value: string } }) => patch({ [key]: e.currentTarget.value }),
  });

  const passwordNeeded =
    !locked &&
    saved.hasPassword &&
    !!form.username.trim() &&
    !form.password &&
    (form.host.trim().toLowerCase() !== saved.host.toLowerCase() || Number(form.port) !== saved.port);
  const incomplete = !form.host.trim() || !form.fromAddress.trim() || !/^\d+$/.test(form.port) || passwordNeeded;

  const run = async (action: () => Promise<MailStatus>, done: string) => {
    setBusy(true);
    try {
      const next = await action();
      setForm((f) => ({ ...f, password: "" }));
      onSaved(next);
      notifications.show({ message: t(done) });
    } catch (err) {
      notifications.show({ color: "red", message: t(errorText(err) ?? "Could not save") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (locked || incomplete) return;
        run(
          () =>
            updateMailSettings({
              ...form,
              port: Number(form.port),
              password: form.password || undefined,
            }),
          "Saved",
        );
      }}
    >
      <Stack gap="md" maw={560}>
        <div>
          <Text size="sm" fw={500} mb={4}>{t("Encryption")}</Text>
          <SegmentedControl
            fullWidth
            aria-label={t("Encryption")}
            disabled={locked}
            value={form.encryption}
            onChange={(v) => patch({ encryption: v as MailEncryption, port: String(DEFAULT_PORT[v as MailEncryption]) })}
            data={[
              { value: "starttls", label: t("STARTTLS, port 587 (usual)") },
              { value: "tls", label: t("TLS, port 465") },
            ]}
          />
        </div>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label={t("Mail server")} placeholder="mail.example.org" {...field("host")} />
          <TextInput label={t("Port")} inputMode="numeric" {...field("port")} />
        </SimpleGrid>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label={t("User name")} description={t("Empty if the mail server needs no login")} autoComplete="off" {...field("username")} />
          <PasswordInput
            label={t("Password")}
            description={saved.hasPassword ? t("Saved. Leave empty to keep it.") : " "}
            placeholder={saved.hasPassword ? "••••••••" : undefined}
            autoComplete="new-password"
            error={passwordNeeded ? t("The server address was changed. Enter the password again.") : undefined}
            {...field("password")}
          />
        </SimpleGrid>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label={t("Sender address")} placeholder="libredoc@example.org" {...field("fromAddress")} />
          <TextInput label={t("Sender name")} placeholder="LibreDoc" {...field("fromName")} />
        </SimpleGrid>
        {!locked && (
          <Group justify="space-between">
            <Button type="submit" size="xs" loading={busy} disabled={incomplete || !dirty}>
              {t("Save")}
            </Button>
            {!!saved.host && (
              <Button size="xs" variant="subtle" color="red" disabled={busy} onClick={() => run(removeMailSettings, "Mail server removed")}>
                {t("Remove mail server")}
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </form>
  );
}

export default function MailSettings() {
  const { t } = useTranslation();
  const { isAdmin, can } = useUserRole() as any;
  const allowed = typeof can === "function" ? can("settings") : isAdmin;
  const { data, isLoading, isError } = useQuery({
    queryKey: ["libredoc-mail-status"],
    queryFn: getMailStatus,
    enabled: allowed,
  });
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [result, setResult] = useState<TestMailResult | null>(null);

  if (!allowed) return <Navigate to="/settings/account/profile" replace />;

  const saved = (next: MailStatus) => {
    queryClient.setQueryData(["libredoc-mail-status"], next);
    queryClient.invalidateQueries({ queryKey: ["libredoc-mail-available"] });
    setResult(null);
  };

  const test = async () => {
    setSending(true);
    setResult(null);
    try {
      setResult(await sendTestMail());
    } catch (err: any) {
      setResult({ sent: false, reason: "failed", error: errorText(err) });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <DocumentTitle title={t("Email delivery")} />
      <SettingsTitle title={t("Email delivery")} />
      <Text size="sm" c="dimmed" mb="md">
        {t(
          "LibreDoc sends e-mails for “Forgot password”, invitations and notifications. Enter your mail server here and send a test e-mail to yourself.",
        )}
      </Text>

      {isError && <Alert color="red">{t("Could not load")}</Alert>}

      {!isLoading && data && (
        <Stack gap="md">
          {data.managedByServer && (
            <Alert color="blue" icon={<IconInfoCircle size={16} />} role="note">
              {t("Set by the server configuration (.env)")}
            </Alert>
          )}

          {data.warnings.map((w) => (
            <Alert key={w} color={WARNINGS[w].color} icon={<IconInfoCircle size={16} />} role="note">
              {t(WARNINGS[w].text)}
            </Alert>
          ))}

          <Group gap="xs">
            <Text size="sm" c="dimmed">{t("Operation")}</Text>
            <Badge color={data.ready ? "green" : data.sends ? "red" : "gray"} variant="light">
              {data.ready ? t("Ready") : data.sends ? t("Incomplete") : t("Off")}
            </Badge>
          </Group>

          {data.driver !== "postmark" && <MailServerForm status={data} onSaved={saved} onDirty={setDirty} />}

          {data.blockedDomains.length > 0 && (
            <Text size="sm" c="dimmed">
              {t("Blocked domains")}: {data.blockedDomains.join(", ")}
            </Text>
          )}

          <Group>
            <Button size="xs" onClick={test} loading={sending} disabled={!data.ready || dirty}>
              {t("Send test e-mail to me")}
            </Button>
            <Text size="xs" c="dimmed">{t("The test uses the saved settings.")}</Text>
          </Group>

          {result && (
            <Alert color={result.sent ? "green" : "red"} role="status">
              {result.sent
                ? t("Test e-mail sent. Check your inbox.")
                : (
                    <>
                      {t(TEST_HINT[result.hint ?? ""] ?? TEST_REASON[result.reason ?? "failed"] ?? TEST_REASON.failed)}
                      {result.error && (
                        <Text size="xs" mt={4} style={{ wordBreak: "break-word" }}>
                          {result.error}
                        </Text>
                      )}
                    </>
                  )}
            </Alert>
          )}
        </Stack>
      )}
    </>
  );
}
