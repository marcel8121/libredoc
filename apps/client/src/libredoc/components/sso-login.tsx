// LibreDoc (AGPL-3.0).
import { useEffect } from "react";
import { Alert, Button, Divider, Stack } from "@mantine/core";
import { IconAlertCircle, IconKey } from "@tabler/icons-react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useWorkspacePublicDataQuery } from "@/features/workspace/queries/workspace-query.ts";
import { LdapLoginButton } from "@/libredoc/ldap/ldap-login";
import { knownSsoError, ssoLoginUrl } from "@/libredoc/sso/sso-service";

interface Props {
  mode?: "login" | "join";
  joinCode?: string;
}

export default function SsoLogin({ mode = "login" }: Props) {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const { data } = useWorkspacePublicDataQuery();
  const all = data?.authProviders ?? [];
  const oidc = all.filter((p) => p.type === "oidc");
  const ldap = mode === "login" ? all.filter((p) => p.type === "ldap") : [];
  const ssoError = knownSsoError(params.get("ssoError"), i18n.exists.bind(i18n));

  useEffect(() => {
    if (!ssoError) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("ssoError");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [ssoError]);

  if (!oidc.length && !ldap.length && !ssoError) return null;

  return (
    <Stack gap="sm" mb="md">
      {ssoError && (
        <Alert color="red" variant="light" icon={<IconAlertCircle size={18} />}>
          {t(ssoError)}
        </Alert>
      )}
      {oidc.map((provider) => (
        <Button
          key={provider.id}
          component="a"
          href={ssoLoginUrl(provider.id, { mode: "login", redirect: params.get("redirect") ?? undefined })}
          variant="default"
          fullWidth
          leftSection={<IconKey size={18} />}
        >
          {t("Continue with {{name}}", { name: provider.name })}
        </Button>
      ))}
      {ldap.map((provider) => (
        <LdapLoginButton key={provider.id} provider={provider} />
      ))}
      {oidc.length + ldap.length > 0 && !data?.enforceSso && (
        <Divider label={t("or")} labelPosition="center" my={4} />
      )}
    </Stack>
  );
}
