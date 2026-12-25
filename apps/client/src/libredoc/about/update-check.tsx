// LibreDoc (AGPL-3.0).
import { useState } from "react";
import { Button, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import api from "@/lib/api-client";
import { LIBREDOC_VERSION } from "@/libredoc/branding/brand.ts";
import { ExternalLink } from "./external-link";

export function isNewer(latest: string, current: string): boolean {
  const a = latest.split(".").map(Number);
  const b = current.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

type State =
  | { status: "idle" | "loading" | "current" | "failed" | "unusable" }
  | { status: "available"; version: string; url: string };

export function UpdateCheck() {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ status: "idle" });

  const check = async () => {
    setState({ status: "loading" });
    try {
      const { data } = await api.post<{ latestVersion: string; releaseUrl: string }>("/libredoc/update-check");
      setState(
        isNewer(data.latestVersion, LIBREDOC_VERSION)
          ? { status: "available", version: data.latestVersion, url: data.releaseUrl }
          : { status: "current" },
      );
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code;
      setState({ status: code === "UPDATE_CHECK_UNUSABLE_ANSWER" ? "unusable" : "failed" });
    }
  };

  return (
    <>
      <Button size="xs" variant="default" loading={state.status === "loading"} onClick={check}>
        {t("Check for updates")}
      </Button>
      <div role="status" style={{ flexBasis: "100%" }}>
        {state.status === "current" && <Text size="sm">{t("You are up to date.")}</Text>}
        {state.status === "failed" && (
          <Text size="sm">{t("GitHub could not be reached. This is normal if the server has no internet access.")}</Text>
        )}
        {state.status === "unusable" && (
          <Text size="sm">
            {t("GitHub gave no usable answer. A proxy or firewall may have replied instead. Please try again later.")}
          </Text>
        )}
        {state.status === "available" && (
          <>
            <Text size="sm">
              {t("Version {{version}} is available", { version: state.version })}{" "}
              <ExternalLink href={state.url}>{t("Release notes")}</ExternalLink>
            </Text>
            <Text size="sm" c="dimmed">
              {t("Your administrator updates LibreDoc by pulling the new container image.")}
            </Text>
          </>
        )}
      </div>
    </>
  );
}
