// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Divider,
  Group,
  NumberInput,
  Stack,
  Switch,
  Text,
  Title,
} from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import api from "@/lib/api-client";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import useUserRole from "@/hooks/use-user-role.tsx";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { updateWorkspace } from "@/features/workspace/services/workspace-service.ts";
import { getMfaStatus } from "@/libredoc/mfa/mfa-service";
import { LoginGuardSection } from "@/libredoc/login-guard/login-guard-section";
import { LdapProvidersSection } from "@/libredoc/ldap/ldap-providers-section";
import { SsoProvidersSection } from "@/libredoc/sso/sso-providers-section";
import WorkspaceDataSection from "../components/workspace-data-section";

export type PasswordPolicy = {
  minLength: number;
  requireNumber: boolean;
  requireMixedCase: boolean;
  requireSymbol: boolean;
};

const getPasswordPolicy = async () =>
  (await api.post<PasswordPolicy>("/security-settings/password-policy")).data;

const errorMessage = (err: any) => {
  const msg = err?.response?.data?.message ?? err?.message;
  return Array.isArray(msg) ? msg.join(", ") : msg;
};

function PasswordPolicySection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["password-policy"],
    queryFn: getPasswordPolicy,
  });
  const [form, setForm] = useState<PasswordPolicy | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  if (!form) return null;

  const dirty = JSON.stringify(form) !== JSON.stringify(data);

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.post<PasswordPolicy>(
        "/security-settings/password-policy/update",
        form,
      );
      queryClient.setQueryData(["password-policy"], res.data);
      notifications.show({ message: t("Password rules saved") });
    } catch (err) {
      notifications.show({
        message: t(errorMessage(err) ?? "Error"),
        color: "red",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        {t(
          "Apply to new accounts and whenever a password is changed or reset. Existing passwords keep working. A longer password is usually better than complex rules.",
        )}
      </Text>
      <NumberInput
        label={t("Minimum length")}
        min={8}
        max={64}
        w={160}
        value={form.minLength}
        onChange={(v) => setForm({ ...form, minLength: Number(v) || 8 })}
      />
      <Checkbox
        label={t("Must contain a number")}
        checked={form.requireNumber}
        onChange={(e) =>
          setForm({ ...form, requireNumber: e.currentTarget.checked })
        }
      />
      <Checkbox
        label={t("Must contain upper and lower case letters")}
        checked={form.requireMixedCase}
        onChange={(e) =>
          setForm({ ...form, requireMixedCase: e.currentTarget.checked })
        }
      />
      <Checkbox
        label={t("Must contain a special character")}
        checked={form.requireSymbol}
        onChange={(e) =>
          setForm({ ...form, requireSymbol: e.currentTarget.checked })
        }
      />
      <Group>
        <Button onClick={save} loading={busy} disabled={!dirty}>
          {t("Save")}
        </Button>
      </Group>
    </Stack>
  );
}

function MfaEnforcementSection() {
  const { t } = useTranslation();
  const [workspace, setWorkspace] = useAtom(workspaceAtom);
  const [busy, setBusy] = useState(false);
  const { data: myMfa } = useQuery({
    queryKey: ["mfa-status"],
    queryFn: getMfaStatus,
  });
  const enforced = !!workspace?.enforceMfa;

  const save = async (value: boolean) => {
    setBusy(true);
    try {
      setWorkspace(await updateWorkspace({ enforceMfa: value }));
    } catch (err) {
      notifications.show({ message: t(errorMessage(err) ?? "Error"), color: "red" });
    } finally {
      setBusy(false);
    }
  };

  const handleChange = (value: boolean) => {
    if (value && myMfa && !myMfa.isEnabled) {
      modals.openConfirmModal({
        title: t("Enforce two-factor authentication"),
        children: (
          <Text size="sm">
            {t(
              "You have not set up two-factor authentication yourself yet. You will be asked to set it up the next time you sign in.",
            )}
          </Text>
        ),
        labels: { confirm: t("Enforce"), cancel: t("Cancel") },
        onConfirm: () => save(true),
      });
      return;
    }
    save(value);
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="nowrap" gap="xl">
        <div>
          <Title order={4}>{t("Enforce two-factor authentication")}</Title>
          <Text size="sm" c="dimmed">
            {t(
              "Once enforced, all members must enable two-factor authentication to access the workspace.",
            )}
          </Text>
        </div>
        <Switch
          checked={enforced}
          disabled={busy}
          onChange={(e) => handleChange(e.currentTarget.checked)}
          aria-label={t("Toggle MFA enforcement")}
        />
      </Group>
      <Alert variant="light" icon={<IconInfoCircle size={18} />}>
        {t(
          "Applies from the next sign-in. If a member loses their phone, you can reset their two-factor authentication under Members.",
        )}
      </Alert>
    </Stack>
  );
}

export default function Security() {
  const { t } = useTranslation();
  const { isAdmin, can } = useUserRole();

  if (!isAdmin) return <Navigate to="/settings/account/profile" replace />;

  return (
    <>
      <DocumentTitle title={t("Security")} />
      <SettingsTitle title={t("Security")} />
      <MfaEnforcementSection />
      <Divider my="xl" />
      <Title order={4} mb="xs">
        {t("Password rules")}
      </Title>
      <PasswordPolicySection />
      <Divider my="xl" />
      <SsoProvidersSection />
      <Divider my="xl" />
      <LdapProvidersSection />
      <Divider my="xl" />
      <WorkspaceDataSection />
      {can("members") && (
        <>
          <Divider my="xl" />
          <LoginGuardSection />
        </>
      )}
    </>
  );
}
