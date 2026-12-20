// LibreDoc (AGPL-3.0).
import { Anchor, Badge, Divider, Group, List, Stack, Text, Title } from "@mantine/core";
import { IconExternalLink } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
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
} from "@/libredoc/branding/brand.ts";

export function sourceUrl(): string {
  const raw = typeof window !== "undefined" ? (window as any).CONFIG?.LIBREDOC_SOURCE_URL : undefined;
  try {
    const u = new URL(String(raw ?? ""));
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
  }
  return PROJECT_URL;
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Anchor href={href} target="_blank" rel="noopener noreferrer" size="sm" underline="always">
      {children}
      <IconExternalLink size={13} style={{ marginLeft: 4, verticalAlign: "-1px" }} aria-hidden />
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {" "}
        ({t("opens in a new tab")})
      </span>
    </Anchor>
  );
}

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
  const title = t("About {{name}}", { name: APP_NAME });
  return (
    <>
      <DocumentTitle title={title} />
      <SettingsTitle title={title} />

      <Stack gap="lg" maw={680}>
        <div>
          <Group gap="sm" align="center">
            <img src={DEFAULT_LOGO} alt="" width={40} height={40} />
            <Title order={2} size="h3">
              {APP_NAME}
            </Title>
            <Badge variant="light" size="lg" tt="none">
              v{LIBREDOC_VERSION}
            </Badge>
          </Group>
          <Text c="dimmed" mt={4}>
            {t("A privacy-first fork of {{upstream}}", { upstream: UPSTREAM_NAME })}
          </Text>
        </div>

        <Text>
          {t(
            "LibreDoc is a fork of Docmost with many additional features. There is no paywall, no license key and no telemetry. The project puts its weight on extended hardening, privacy and security: privacy first.",
          )}
        </Text>

        <List spacing={6} size="sm">
          <List.Item>{t("All features are included. Nothing is locked behind a paid edition.")}</List.Item>
          <List.Item>
            {t(
              "Nothing is sent to the developers or to third parties. E-mail, sign-in providers, AI and diagrams are only contacted when you set them up.",
            )}
          </List.Item>
          <List.Item>
            {t(
              "Extended hardening: roles and page permissions, login protection, two-step verification, audit log and session rules.",
            )}
          </List.Item>
          <List.Item>
            {t("Privacy tools: data minimisation, a deletion concept and a subject access report for administrators.")}
          </List.Item>
        </List>

        <Divider />

        <Stack gap="xs">
          <Row label={t("Version")}>
            <Text size="sm">
              {APP_NAME} {LIBREDOC_VERSION}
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
          <Row label={t("Project page")}>
            <ExternalLink href={PROJECT_URL}>{PROJECT_URL.replace("https://", "")}</ExternalLink>
          </Row>
          <Row label={t("Source code")}>
            <ExternalLink href={sourceUrl()}>{sourceUrl().replace(/^https?:\/\//, "")}</ExternalLink>
          </Row>
          <Row label={t("License")}>
            <ExternalLink href={LICENSE_URL}>{LICENSE_NAME}</ExternalLink>
          </Row>
        </Stack>

        <Divider />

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
