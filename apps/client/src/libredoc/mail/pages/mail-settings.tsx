// LibreDoc (AGPL-3.0).
import { useState } from "react";
import { Alert, Badge, Button, Group, Stack, Table, Text } from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import useUserRole from "@/hooks/use-user-role.tsx";
import { MailWarning, TestMailResult, getMailStatus, sendTestMail } from "../mail-service";

export const WARNINGS: Record<MailWarning, { color: string; text: string }> = {
  "log-driver": {
    color: "yellow",
    text: "No e-mails are sent. Without a mail server, “Forgot password” and invitations do not arrive and e-mail notifications are dropped (notifications in the application still work). Set MAIL_DRIVER=smtp and the SMTP_* variables on the server.",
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
    text: "No user name and password are set (SMTP_USERNAME, SMTP_PASSWORD). That is fine for a relay in the closed internal network.",
  },
};

const TLS_LABEL: Record<string, string> = {
  implicit: "Encrypted from the start (TLS)",
  "starttls-required": "Encryption required (STARTTLS)",
  "starttls-optional": "Encryption optional (STARTTLS)",
  none: "Not encrypted",
};

const TEST_REASON: Record<string, string> = {
  "not-configured": "The mail server is not configured completely.",
  "recipient-blocked": "Your e-mail domain is blocked for sending (MAIL_BLOCKED_RECIPIENT_DOMAINS).",
  failed: "The mail server did not accept the e-mail.",
};

export default function MailSettings() {
  const { t } = useTranslation();
  const { isAdmin, can } = useUserRole() as any;
  const allowed = typeof can === "function" ? can("settings") : isAdmin;
  const { data, isLoading, isError } = useQuery({
    queryKey: ["libredoc-mail-status"],
    queryFn: getMailStatus,
    enabled: allowed,
  });
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<TestMailResult | null>(null);

  if (!allowed) return <Navigate to="/settings/account/profile" replace />;

  const test = async () => {
    setSending(true);
    setResult(null);
    try {
      setResult(await sendTestMail());
    } catch (err: any) {
      const m = err?.response?.data?.message;
      setResult({ sent: false, reason: "failed", error: Array.isArray(m) ? m[0] : m });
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
          "LibreDoc sends e-mails for “Forgot password”, invitations and notifications. The mail server is set on the server (environment variables) so that passwords do not end up in the database. Here you see the state and can send a test e-mail to yourself.",
        )}
      </Text>

      {isError && <Alert color="red">{t("Could not load")}</Alert>}

      {!isLoading && data && (
        <Stack gap="md">
          {data.warnings.map((w) => (
            <Alert key={w} color={WARNINGS[w].color} icon={<IconInfoCircle size={16} />} role="note">
              {t(WARNINGS[w].text)}
            </Alert>
          ))}

          <Table withRowBorders={false} verticalSpacing={4} maw={560}>
            <Table.Tbody>
              <Table.Tr>
                <Table.Td c="dimmed">{t("Operation")}</Table.Td>
                <Table.Td>
                  <Badge color={data.ready ? "green" : data.sends ? "red" : "gray"} variant="light">
                    {data.ready ? t("Ready") : data.sends ? t("Incomplete") : t("Off")}
                  </Badge>{" "}
                  <Text span size="sm" c="dimmed">
                    ({data.driver})
                  </Text>
                </Table.Td>
              </Table.Tr>
              {data.driver === "smtp" && (
                <>
                  <Table.Tr>
                    <Table.Td c="dimmed">{t("Mail server")}</Table.Td>
                    <Table.Td>{data.host ? `${data.host}${data.port ? ":" + data.port : ""}` : "–"}</Table.Td>
                  </Table.Tr>
                  <Table.Tr>
                    <Table.Td c="dimmed">{t("Encryption")}</Table.Td>
                    <Table.Td>{data.tls ? t(TLS_LABEL[data.tls]) : "–"}</Table.Td>
                  </Table.Tr>
                  <Table.Tr>
                    <Table.Td c="dimmed">{t("Mail server credentials")}</Table.Td>
                    <Table.Td>{data.hasCredentials ? t("set on the server") : t("not set")}</Table.Td>
                  </Table.Tr>
                </>
              )}
              <Table.Tr>
                <Table.Td c="dimmed">{t("Sender")}</Table.Td>
                <Table.Td>{data.fromAddress ? `${data.fromName} <${data.fromAddress}>` : "–"}</Table.Td>
              </Table.Tr>
              {data.blockedDomains.length > 0 && (
                <Table.Tr>
                  <Table.Td c="dimmed">{t("Blocked domains")}</Table.Td>
                  <Table.Td>{data.blockedDomains.join(", ")}</Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>

          <Group>
            <Button size="xs" onClick={test} loading={sending} disabled={!data.ready}>
              {t("Send test e-mail to me")}
            </Button>
          </Group>

          {result && (
            <Alert color={result.sent ? "green" : "red"} role="status">
              {result.sent
                ? t("Test e-mail sent. Check your inbox.")
                : (
                    <>
                      {t(TEST_REASON[result.reason ?? "failed"] ?? TEST_REASON.failed)}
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
