// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useEffect } from "react";
import { Button, Divider, Group, Stack, Text } from "@mantine/core";
import { IconKey } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { useWorkspacePublicDataQuery } from "@/features/workspace/queries/workspace-query.ts";
import { knownSsoError, listLinkedAccounts, ssoLoginUrl, unlinkAccount } from "./sso-service";

export function LinkedAccountsSection() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const { data: workspace } = useWorkspacePublicDataQuery();
  const { data: linked } = useQuery({ queryKey: ["sso-linked"], queryFn: listLinkedAccounts });
  const providers = (workspace?.authProviders ?? []).filter((p) => p.type === "oidc");

  useEffect(() => {
    const error = knownSsoError(params.get("ssoError"), i18n.exists.bind(i18n));
    if (params.get("ssoLinked")) {
      notifications.show({ message: t("Account connected") });
    } else if (error) {
      notifications.show({ message: t(error), color: "red" });
    }
    if (error || params.get("ssoLinked")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!providers.length) return null;
  const linkedIds = new Set(linked?.items.map((i) => i.providerId));

  const unlink = async (id: string) => {
    try {
      await unlinkAccount(id);
      queryClient.invalidateQueries({ queryKey: ["sso-linked"] });
    } catch (err: any) {
      notifications.show({ message: t(err?.response?.data?.message ?? "Error"), color: "red" });
    }
  };

  return (
    <div>
      <Divider my="lg" />
      <Text size="md">{t("Connected accounts")}</Text>
      <Text size="sm" c="dimmed" mb="sm">
        {t("Sign in with one of these instead of your password.")}
      </Text>
      <Stack gap="xs">
        {providers.map((provider) => (
          <Group key={provider.id} justify="space-between" wrap="nowrap">
            <Group gap="sm">
              <IconKey size={18} />
              <Text size="sm">{provider.name}</Text>
            </Group>
            {linkedIds.has(provider.id) ? (
              <Button variant="default" size="xs" onClick={() => unlink(provider.id)}>
                {t("Disconnect")}
              </Button>
            ) : (
              <Button
                variant="default"
                size="xs"
                component="a"
                href={ssoLoginUrl(provider.id, { mode: "link" })}
              >
                {t("Connect")}
              </Button>
            )}
          </Group>
        ))}
      </Stack>
    </div>
  );
}
