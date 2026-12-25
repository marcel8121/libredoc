import { Alert, Divider, Group, Stack, Text, Title } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import useUserRole from "@/hooks/use-user-role.tsx";
import { DEFAULT_LOGO } from "@/libredoc/branding/brand-logo.tsx";
import {
  APP_NAME,
  AUTHOR_NAME,
  AUTHOR_URL,
  LIBREDOC_VERSION,
  LICENSE_NAME,
  LICENSE_URL,
  PROJECT_URL,
  UPSTREAM_NAME,
  UPSTREAM_URL,
  UPSTREAM_VERSION,
  edgeBuild,
} from "@/libredoc/branding/brand.ts";
import { ExternalLink } from "./external-link";
import { UpdateCheck } from "./update-check";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Group gap="md" wrap="nowrap" align="baseline">
      <Text size="sm" c="dimmed" w={170} style={{ flexShrink: 0 }}>
        {label}
      </Text>
      <div>{children}</div>
    </Group>
  );
}

export default function AboutLibreDoc() {
  const { t } = useTranslation();
  const { can } = useUserRole();
  const edge = edgeBuild();
  const title = t("About {{name}}", { name: APP_NAME });
  return (
    <>
      <DocumentTitle title={title} />
      <SettingsTitle title={title} />

      <Stack gap="lg" maw={680}>
        <Group gap="sm" align="center">
          <img src={DEFAULT_LOGO} alt="" width={40} height={40} />
          <Title order={2} size="h3">
            {APP_NAME}
          </Title>
          <Text c="dimmed">v{LIBREDOC_VERSION}</Text>
          {can("settings") && <UpdateCheck />}
        </Group>

        {edge && (
          <Alert variant="light" color="orange" icon={<IconAlertTriangle size={18} />} title={t("You are using an edge build")}>
            {t(
              "This is the current state of development. It may contain errors and unfinished features and is not meant for production use.",
            )}
          </Alert>
        )}

        <Text>
          {t(
            "LibreDoc is a wiki for teams that want to keep their documentation on their own server. It is based on Docmost, is free software and sends no usage data.",
          )}
        </Text>

        <Divider />

        <Stack gap="xs">
          <Row label={t("Version")}>
            <Text size="sm">
              {APP_NAME} {LIBREDOC_VERSION}
              {edge && ` (${edge})`}
            </Text>
          </Row>
          <Row label={t("Based on")}>
            <Text size="sm">
              {UPSTREAM_NAME} {t("core")} {UPSTREAM_VERSION}
            </Text>
          </Row>
          <Row label={t("Author")}>
            <ExternalLink href={AUTHOR_URL}>{AUTHOR_NAME}</ExternalLink>
          </Row>
          <Row label={t("Source code")}>
            <ExternalLink href={PROJECT_URL}>{PROJECT_URL.replace("https://", "")}</ExternalLink>
          </Row>
          <Row label={t("License")}>
            <ExternalLink href={LICENSE_URL}>{LICENSE_NAME}</ExternalLink>
          </Row>
        </Stack>

        <Text size="sm" c="dimmed">
          {t("{{name}} is built on", { name: APP_NAME })}{" "}
          <ExternalLink href={UPSTREAM_URL}>{UPSTREAM_NAME}</ExternalLink>
          {". "}
          {t("Thank you to its authors and contributors.")}
        </Text>
      </Stack>
    </>
  );
}
