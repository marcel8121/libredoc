// LibreDoc (AGPL-3.0).
import { useState } from "react";
import {
  Accordion,
  Alert,
  Button,
  Code,
  FileButton,
  Group,
  List,
  Modal,
  PasswordInput,
  Radio,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Stepper,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { IconAlertTriangle, IconCheck, IconPlugConnected, IconUpload } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import {
  createLdapProvider,
  ILdapProvider,
  ILdapTestResult,
  testLdapConfig,
  updateLdapProvider,
} from "./ldap-service";
import {
  addressOf,
  defaultPort,
  emptyForm,
  Encryption,
  fromProvider,
  LdapForm,
  ServerType,
  toInput,
  validAddress,
  withServerType,
} from "./ldap-form";
import { GroupSettings } from "./ldap-group-settings";

const LAST_STEP = 4;

const errorText = (err: any): string => {
  const m = err?.response?.data?.message;
  return (Array.isArray(m) ? m[0] : m) ?? "Error";
};

const domainOf = (baseDn: string) =>
  [...baseDn.matchAll(/dc=([^,]+)/gi)].map((m) => m[1]).join(".") || "example.org";

export function LdapWizard({
  provider,
  onClose,
  onSaved,
}: {
  provider: ILdapProvider | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<LdapForm>(() => (provider ? fromProvider(provider) : emptyForm));
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(provider ? LAST_STEP : 0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ILdapTestResult | null>(null);
  const [testUser, setTestUser] = useState("");

  const isAd = form.serverType === "ad";
  const patch = (values: Partial<LdapForm>) => {
    setForm((f) => ({ ...f, ...values }));
    setResult(null);
  };
  const field = (key: keyof LdapForm) => ({
    value: form[key] as string,
    onChange: (e: { currentTarget: { value: string } }) => patch({ [key]: e.currentTarget.value }),
  });

  const passwordNeeded =
    !!provider?.hasBindPassword &&
    !form.bindPassword &&
    addressOf(form).toLowerCase() !== addressOf(fromProvider(provider)).toLowerCase();

  const goTo = (next: number) => {
    setResult(null);
    setStep(next);
    setReached((r) => Math.max(r, next));
  };

  const runTest = async (scope: "connection" | "account" | "user") => {
    setBusy(true);
    setResult(null);
    const { bindDn, bindPassword, baseDn, ...rest } = toInput(form);
    try {
      const res = await testLdapConfig({
        ...rest,
        ...(scope === "connection" ? { bindDn: "" } : { bindDn, bindPassword }),
        ...(scope !== "connection" && baseDn ? { baseDn } : {}),
        ...(scope === "user" ? { username: testUser.trim() } : {}),
        ...(scope !== "connection" && provider ? { id: provider.id } : {}),
      });
      setResult(res);
      if (res.suggestedBaseDn) {
        setForm((f) => (f.baseDn ? f : { ...f, baseDn: res.suggestedBaseDn }));
      }
      return res.ok;
    } catch (err) {
      setResult({ ok: false, message: errorText(err), steps: [] });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      if (provider) await updateLdapProvider({ id: provider.id, ...toInput(form) });
      else await createLdapProvider(toInput(form));
      notifications.show({ message: t("Saved") });
      onSaved();
      onClose();
    } catch (err) {
      notifications.show({ message: t(errorText(err)), color: "red" });
    } finally {
      setBusy(false);
    }
  };

  const next = async () => {
    if (step === 1 && !result?.ok && !(await runTest("connection"))) return;
    if (step === 2 && !result?.ok && !(await runTest("account"))) return;
    goTo(step + 1);
  };

  const incomplete =
    (step >= 1 && !validAddress(form)) ||
    (step >= 2 && (!form.baseDn.trim() || passwordNeeded));

  const readCaFile = async (file: File | null) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    patch({
      caCert: text.includes("-----BEGIN") ? text : btoa(String.fromCharCode(...bytes)),
    });
  };

  return (
    <Modal
      opened
      onClose={onClose}
      title={provider ? t("Edit LDAP directory") : t("Add LDAP directory")}
      size="xl"
      closeOnClickOutside={false}
    >
      <Stepper
        active={step}
        onStepClick={(i) => i <= reached && goTo(i)}
        size="xs"
        iconSize={28}
        mb="md"
      >
        {["Directory", "Connection", "Service account", "Access", "Test and finish"].map((label, i) => (
          <Stepper.Step key={label} label={t(label)} allowStepSelect={i <= reached} />
        ))}
      </Stepper>

      <Stack gap="md">
        {step === 0 && (
          <>
            <Radio.Group
              label={t("Which directory do you use?")}
              value={form.serverType}
              onChange={(v) => {
                setForm((f) => withServerType(f, v as ServerType));
                setResult(null);
              }}
            >
              <Stack gap="xs" mt="xs">
                <Radio value="ad" label="Microsoft Active Directory" description={t("Windows domain, also Samba AD and Univention")} />
                <Radio value="generic" label={t("Other LDAP server")} description={t("For example OpenLDAP or 389 Directory Server")} />
              </Stack>
            </Radio.Group>
            <TextInput
              label={t("Button name")}
              description={t('Shown as "Continue with …" on the login page.')}
              placeholder={isAd ? "Active Directory" : "LDAP"}
              {...field("name")}
            />
            <Alert variant="light" p="sm" title={t("You will need")}>
              <List size="sm">
                <List.Item>{t("the full name of the directory server, e.g. dc01.example.org")}</List.Item>
                <List.Item>{t("a service account that may read the directory (no administrator rights)")}</List.Item>
                <List.Item>{t("the CA certificate of your organisation, if the server uses an internal certificate")}</List.Item>
              </List>
            </Alert>
          </>
        )}

        {step === 1 && (
          <>
            <div>
              <Text size="sm" fw={500} mb={4}>{t("Encryption")}</Text>
              <SegmentedControl
                fullWidth
                aria-label={t("Encryption")}
                value={form.encryption}
                onChange={(v) => patch({ encryption: v as Encryption, port: defaultPort(v as Encryption) })}
                data={[
                  { value: "ldaps", label: t("LDAPS, port 636 (recommended)") },
                  { value: "starttls", label: t("StartTLS, port 389") },
                ]}
              />
              <Text size="xs" c="dimmed" mt={4}>
                {t("Both are encrypted and need a certificate on the server. Unencrypted connections are not possible.")}
              </Text>
            </div>
            <SimpleGrid cols={{ base: 1, sm: 2 }} style={{ alignItems: "end" }}>
              <TextInput
                label={t("Server name")}
                description={t("The name in the certificate, not the IP address")}
                placeholder="dc01.example.org"
                {...field("host")}
              />
              <TextInput label={t("Port")} inputMode="numeric" {...field("port")} />
            </SimpleGrid>
            <Textarea
              label={t("CA certificate")}
              description={t("Only needed if the server certificate comes from an internal authority. Export the root certificate as Base-64 (.cer).")}
              placeholder="-----BEGIN CERTIFICATE-----"
              autosize
              minRows={3}
              maxRows={6}
              styles={{ input: { fontFamily: "monospace", fontSize: 12 } }}
              {...field("caCert")}
            />
            <FileButton onChange={readCaFile} accept=".cer,.crt,.pem,.der">
              {(props) => (
                <Button {...props} size="xs" variant="default" leftSection={<IconUpload size={14} />} style={{ alignSelf: "flex-start" }}>
                  {t("Choose certificate file")}
                </Button>
              )}
            </FileButton>
          </>
        )}

        {step === 2 && (
          <>
            <TextInput
              label={t("Service account")}
              description={isAd ? t("As name@domain or as a full DN") : t("As a full DN. Empty for anonymous search")}
              placeholder={isAd ? `svc-libredoc@${domainOf(form.baseDn)}` : "cn=libredoc,ou=services,dc=example,dc=org"}
              {...field("bindDn")}
            />
            <PasswordInput
              label={t("Password")}
              autoComplete="new-password"
              placeholder={provider?.hasBindPassword ? t("Unchanged") : ""}
              error={passwordNeeded && t("The server address was changed. Enter the bind password again.")}
              {...field("bindPassword")}
            />
            <TextInput
              label={t("Search people below (base DN)")}
              description={t("Everyone below this point of the directory can be found.")}
              placeholder={isAd ? "DC=example,DC=org" : "ou=people,dc=example,dc=org"}
              {...field("baseDn")}
            />
          </>
        )}

        {step === 3 && (
          <>
            <Switch
              label={t("Create accounts automatically")}
              description={t("Everyone who is allowed to sign in gets an account at the first sign-in. Otherwise only existing members with the same email address can sign in.")}
              checked={form.allowSignup}
              onChange={(e) => patch({ allowSignup: e.currentTarget.checked })}
            />
            {form.allowSignup && !form.groups.requiredGroup.trim() && (
              <Alert variant="light" color="yellow" p="xs" icon={<IconAlertTriangle size={16} />}>
                {t("At the moment everyone in the directory can create an account. Enter a group below to limit this.")}
              </Alert>
            )}
            <GroupSettings value={form.groups} onChange={(groups) => patch({ groups })} />
            <Accordion variant="contained">
              <Accordion.Item value="advanced">
                <Accordion.Control>{t("Advanced search settings")}</Accordion.Control>
                <Accordion.Panel>
                  <Stack gap="sm">
                    <TextInput
                      label={t("User search filter")}
                      description={t("{{placeholder}} is replaced by what the person types.", { placeholder: "{{username}}" })}
                      {...field("userSearchFilter")}
                    />
                    <SimpleGrid cols={{ base: 1, sm: 3 }}>
                      <TextInput label={t("Username attribute")} {...field("usernameAttribute")} />
                      <TextInput label={t("Email attribute")} {...field("emailAttribute")} />
                      <TextInput label={t("Name attribute")} {...field("nameAttribute")} />
                    </SimpleGrid>
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            </Accordion>
          </>
        )}

        {step === 4 && (
          <>
            <Text size="sm">
              {t("Enter the user name of a colleague to check that the right person and groups are found. No password is needed.")}
            </Text>
            <Group align="flex-end" wrap="nowrap">
              <TextInput
                style={{ flex: 1 }}
                label={t("User name")}
                value={testUser}
                onChange={(e) => setTestUser(e.currentTarget.value)}
              />
              <Button
                variant="default"
                leftSection={<IconPlugConnected size={16} />}
                loading={busy}
                disabled={incomplete || !testUser.trim()}
                onClick={() => runTest("user")}
              >
                {t("Look up")}
              </Button>
            </Group>
            <Switch
              label={t("Show on the sign-in page")}
              checked={form.isEnabled}
              onChange={(e) => patch({ isEnabled: e.currentTarget.checked })}
            />
          </>
        )}

        {result && <TestResult result={result} />}

        <Group justify="space-between">
          <Button variant="default" onClick={() => (step === 0 ? onClose() : goTo(step - 1))}>
            {step === 0 ? t("Cancel") : t("Back")}
          </Button>
          <Group gap="xs">
            {result && !result.ok && step < LAST_STEP && (
              <Button variant="subtle" onClick={() => goTo(step + 1)} disabled={incomplete}>
                {t("Continue anyway")}
              </Button>
            )}
            {step < LAST_STEP ? (
              <Button onClick={next} loading={busy} disabled={incomplete}>
                {step === 1 || step === 2 ? t("Test and continue") : t("Next")}
              </Button>
            ) : (
              <Button onClick={save} loading={busy} disabled={incomplete}>
                {t("Save")}
              </Button>
            )}
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

function TestResult({ result }: { result: ILdapTestResult }) {
  const { t } = useTranslation();
  const { certificate: cert, user } = result;
  return (
    <Alert
      variant="light"
      role="status"
      color={result.ok ? "green" : "red"}
      icon={result.ok ? <IconCheck size={18} /> : <IconAlertTriangle size={18} />}
      title={t(result.message)}
    >
      <Stack gap={4}>
        {user && (
          <Text size="sm">
            {[user.name, user.username, user.email ?? t("no email address")].filter(Boolean).join(" · ")}
          </Text>
        )}
        {result.groups && (
          <Text size="sm">
            {t("Groups found")}: {result.groups.length ? result.groups.join(", ") : t("none")}
          </Text>
        )}
        {result.groupError && (
          <Text size="sm" c="red">
            {t("Group lookup failed")}: {t(result.groupError)}
          </Text>
        )}
        {!result.ok && cert && (
          <Text size="xs" c="dimmed" component="div">
            {t("Certificate of the server")}: {cert.subject || "–"}, {t("issued by")} {cert.issuer || "–"}
            {cert.altNames && (
              <>
                {", "}
                {t("valid for")} <Code>{cert.altNames}</Code>
              </>
            )}
          </Text>
        )}
      </Stack>
    </Alert>
  );
}
