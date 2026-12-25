// LibreDoc (AGPL-3.0).
import { useEffect, useState } from "react";
import { Alert, Button, Checkbox, Group, PasswordInput, SegmentedControl, Stack, Switch, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import {
  AiAdminSettings,
  AiServiceType,
  AiTestResult,
  removeAiConnection,
  saveAiConnection,
  testAiConnection,
} from "@/libredoc/ai/services/ai-service";

const PLACEHOLDER: Record<AiServiceType, string> = {
  ollama: "http://ollama:11434",
  "openai-compatible": "http://ai-server:8000/v1",
};

const errorText = (err: any): string | undefined => {
  const m = err?.response?.data?.message;
  return Array.isArray(m) ? m[0] : m;
};

const sameAddress = (a: string, b: string) => {
  const norm = (v: string) => v.trim().toLowerCase().replace(/\/+$/, "");
  return norm(a) === norm(b);
};

export function AiConnectionForm({
  data,
  reasons,
  onSaved,
}: {
  data: AiAdminSettings;
  reasons: Record<string, string>;
  onSaved: (next: AiAdminSettings) => void;
}) {
  const { t } = useTranslation();
  const locked = data.managedByServer;
  const saved = data.connection;
  const initial = () => ({
    serviceType: saved.serviceType,
    url: saved.url,
    model: saved.model,
    chatModel: saved.chatModel,
    allowExternal: saved.allowExternal,
    apiKey: "",
    removeApiKey: false,
  });
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AiTestResult | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial());

  useEffect(() => {
    setForm(initial());
  }, [JSON.stringify(saved)]);

  const patch = (values: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...values }));
    setResult(null);
  };
  const field = (key: "url" | "model" | "chatModel" | "apiKey") => ({
    value: form[key],
    disabled: locked,
    onChange: (e: { currentTarget: { value: string } }) => patch({ [key]: e.currentTarget.value }),
  });

  const keyNeeded =
    !locked && saved.hasApiKey && !form.apiKey && !form.removeApiKey && !sameAddress(form.url, saved.url);
  const incomplete = !form.url.trim() || !form.model.trim() || keyNeeded;

  const run = async (action: () => Promise<AiAdminSettings>, done: string) => {
    setBusy(true);
    setResult(null);
    try {
      const next = await action();
      setForm((f) => ({ ...f, apiKey: "", removeApiKey: false }));
      onSaved(next);
      notifications.show({ message: t(done) });
    } catch (err) {
      notifications.show({ color: "red", message: t(errorText(err) ?? "Could not save") });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await testAiConnection());
    } catch (err) {
      setResult({ ok: false, message: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (locked || incomplete) return;
        run(() => saveAiConnection({ ...form, apiKey: form.apiKey || undefined }), "Saved");
      }}
    >
      <Stack gap="md" maw={560}>
        <Text fw={500}>{t("AI service")}</Text>
        <SegmentedControl
          fullWidth
          aria-label={t("Service type")}
          disabled={locked}
          value={form.serviceType}
          onChange={(v) => patch({ serviceType: v as AiServiceType })}
          data={[
            { value: "ollama", label: "Ollama" },
            { value: "openai-compatible", label: t("OpenAI-compatible") },
          ]}
        />
        <TextInput label={t("Address")} placeholder={PLACEHOLDER[form.serviceType]} {...field("url")} />
        <TextInput label={t("Model")} {...field("model")} />
        <TextInput label={t("Chat model (optional)")} description={t("Empty: the chat uses the same model")} {...field("chatModel")} />
        <PasswordInput
          label={t("Access key")}
          description={saved.hasApiKey ? t("Saved. Leave empty to keep it.") : t("Only if the service asks for one")}
          placeholder={saved.hasApiKey ? "••••••••" : undefined}
          autoComplete="new-password"
          error={keyNeeded ? t("The server address was changed. Enter the access key again.") : undefined}
          {...field("apiKey")}
        />
        {!locked && saved.hasApiKey && (
          <Checkbox
            label={t("Delete the saved access key")}
            checked={form.removeApiKey}
            onChange={(e) => patch({ removeApiKey: e.currentTarget.checked })}
          />
        )}
        <Switch
          label={t("Text may leave this network")}
          description={t(
            "Needed for services outside your own network. Marked text and excerpts of pages are then sent to that provider. Check data protection and the contract first.",
          )}
          disabled={locked}
          checked={form.allowExternal}
          onChange={(e) => patch({ allowExternal: e.currentTarget.checked })}
        />
        <Group>
          {!locked && (
            <Button type="submit" size="xs" loading={busy} disabled={incomplete || !dirty}>
              {t("Save")}
            </Button>
          )}
          <Button size="xs" variant="default" onClick={test} disabled={busy || dirty || !saved.model}>
            {t("Test connection")}
          </Button>
          {!locked && !!saved.url && (
            <Button size="xs" variant="subtle" color="red" disabled={busy} onClick={() => run(removeAiConnection, "AI service removed")}>
              {t("Remove AI service")}
            </Button>
          )}
        </Group>
        {result && (
          <Alert color={result.ok ? "green" : "red"} role="status">
            {result.ok ? t("The AI service answered.") : t(reasons[result.reason ?? ""] ?? result.message ?? "The AI request failed.")}
          </Alert>
        )}
      </Stack>
    </form>
  );
}
