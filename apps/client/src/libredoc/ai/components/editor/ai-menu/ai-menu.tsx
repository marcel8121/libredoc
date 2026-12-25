// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { useAtom } from "jotai";
import { useTranslation } from "react-i18next";
import {
  ActionIcon,
  Button,
  Group,
  Loader,
  Menu,
  Paper,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowBackUp,
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconCheck,
  IconChevronRight,
  IconFileDescription,
  IconLanguage,
  IconMoodSmile,
  IconPencil,
  IconPlayerStopFilled,
  IconRefresh,
  IconRowInsertBottom,
  IconSend,
  IconSparkles,
  IconTextSpellcheck,
  IconWand,
  IconX,
} from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { getRelativeSelection, relativePositionToAbsolutePosition, ySyncPluginKey } from "@tiptap/y-tiptap";
import { markdownToHtml } from "@docmost/editor-ext";
import { showAiMenuAtom } from "@/features/editor/atoms/editor-atoms";
import { useAiStatus } from "@/libredoc/ai/hooks/use-ai-allowed";
import { AiAction, AiGenerateInput, streamAiText } from "@/libredoc/ai/services/ai-service";
import classes from "./ai-menu.module.css";

type Range = { from: number; to: number };
type Phase = "idle" | "running" | "done" | "error";

const PANEL_WIDTH = 480;
const CONTEXT_CHARS = 4000;

const LANGUAGES = [
  "English",
  "German",
  "French",
  "Spanish",
  "Italian",
  "Dutch",
  "Polish",
  "Turkish",
  "Latin",
];

const TEXT_ACTIONS: { action: AiAction; label: string; icon: typeof IconWand }[] = [
  { action: "improve", label: "Improve writing", icon: IconWand },
  { action: "fixGrammar", label: "Fix spelling & grammar", icon: IconTextSpellcheck },
  { action: "shorter", label: "Make shorter", icon: IconArrowsMinimize },
  { action: "longer", label: "Make longer", icon: IconArrowsMaximize },
  { action: "simplify", label: "Simplify language", icon: IconMoodSmile },
  { action: "summarize", label: "Summarize", icon: IconFileDescription },
];

const CODE = /^ {0,3}(```+|~~~+)[^`\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))|(?<![`\\])(`+)(?!`)(?:(?!\n\s*\n)[\s\S])*?(?<!`)\2(?!`)/gm;

const stripText = (text: string) =>
  text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<\/?[a-z][^>]*>/gi, "");

/** Code is left as it is, everything else loses images and raw HTML. */
export function stripUnsafeMarkdown(markdown: string): string {
  let out = "";
  let last = 0;
  for (const match of markdown.matchAll(CODE)) {
    out += stripText(markdown.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  return out + stripText(markdown.slice(last));
}

/** Second barrier in case the Markdown parser sees code spans differently. */
export function dropActiveContent(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("img, iframe, video, audio, source, object, embed, script, style, [src], [data-src], [srcdoc]").forEach((el) => el.remove());
  return doc.body.innerHTML;
}

type RelativeSelection = { anchor: any; head: any };

function relativeSelection(editor: Editor): RelativeSelection | null {
  const binding = ySyncPluginKey.getState(editor.state)?.binding;
  return binding ? (getRelativeSelection(binding, editor.state) as RelativeSelection) : null;
}

/** Other people may have edited the page while the AI was writing. */
function currentRange(editor: Editor, range: Range, relative: RelativeSelection | null): Range {
  const sync = ySyncPluginKey.getState(editor.state);
  const size = editor.state.doc.content.size;
  const fallback = { from: Math.min(range.from, size), to: Math.min(range.to, size) };
  if (!relative || !sync?.binding) return fallback;
  const [a, b] = [relative.anchor, relative.head].map((p) =>
    relativePositionToAbsolutePosition(sync.doc, sync.type, p, sync.binding.mapping),
  );
  return a === null || b === null ? fallback : { from: Math.min(a, b), to: Math.max(a, b) };
}

const textOf = (editor: Editor, { from, to }: Range) =>
  from === to ? "" : editor.state.doc.textBetween(from, to, "\n\n", " ");

async function toHtml(markdown: string) {
  const html = dropActiveContent(String(await Promise.resolve(markdownToHtml(stripUnsafeMarkdown(markdown).trim()))));
  const single = html.trim().match(/^<p>([\s\S]*)<\/p>$/);
  if (single && !single[1].includes("<p>")) return { html: single[1], inline: true };
  return { html, inline: false };
}

export function EditorAiMenu({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  const [open, setOpen] = useAtom(showAiMenuAtom);
  const status = useAiStatus();
  const enabled = status?.ready === true;
  const maxChars = status?.maxInputChars ?? 30000;

  const [range, setRange] = useState<Range | null>(null);
  const [selectedText, setSelectedText] = useState("");
  const [prompt, setPrompt] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const lastRequest = useRef<AiGenerateInput | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const relativeRef = useRef<RelativeSelection | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase("idle");
    setResult("");
    setError("");
    setPrompt("");
  }, []);

  const close = useCallback(() => {
    reset();
    setRange(null);
    setOpen(false);
  }, [reset, setOpen]);

  useEffect(() => {
    if (!open) return;
    const { from, to } = editor.state.selection;
    setRange({ from, to });
    relativeRef.current = relativeSelection(editor);
    setSelectedText(textOf(editor, { from, to }));
    reset();
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, editor, reset]);

  const place = useCallback(() => {
    if (!range) return;
    try {
      const start = editor.view.coordsAtPos(range.from);
      const end = editor.view.coordsAtPos(range.to);
      const panelHeight = panelRef.current?.offsetHeight ?? 320;
      const width = Math.min(PANEL_WIDTH, window.innerWidth - 32);
      let left = Math.min(start.left, window.innerWidth - width - 16);
      left = Math.max(16, left);
      let top = end.bottom + 8;
      if (top + panelHeight > window.innerHeight - 16 && start.top - panelHeight - 8 > 16) {
        top = start.top - panelHeight - 8;
      }
      setPosition({ top, left });
    } catch {
      setPosition(null);
    }
  }, [editor, range]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
  }, [open, place, phase, result]);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => place();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (panelRef.current?.contains(target)) return;
      if (target?.closest?.(".mantine-Menu-dropdown")) return;
      if (phase === "idle") close();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
    };
  }, [open, close, phase]);

  const contextBefore = () => {
    if (!range) return "";
    const from = Math.max(0, range.from - CONTEXT_CHARS);
    return editor.state.doc.textBetween(from, range.from, "\n\n", " ");
  };

  const run = async (input: AiGenerateInput) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    lastRequest.current = input;
    setPhase("running");
    setResult("");
    setError("");
    try {
      const text = await streamAiText(input, setResult, controller.signal);
      if (controller.signal.aborted) return;
      setResult(text);
      setPhase(text.trim() ? "done" : "error");
      if (!text.trim()) setError(t("The AI returned no text."));
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setError(t(err?.message || "The AI request failed."));
      setPhase("error");
    }
  };

  const runAction = (action: AiAction, extra: Partial<AiGenerateInput> = {}) =>
    run({ action, text: selectedText, ...extra });

  const submitPrompt = () => {
    const value = prompt.trim();
    if (!value) return;
    if (tooLong) return;
    if (selectedText) run({ action: "custom", prompt: value, text: selectedText });
    else run({ action: "write", prompt: value, text: contextBefore() });
  };

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase(result.trim() ? "done" : "idle");
  };

  const blockEnd = (at: Range) => {
    const $to = editor.state.doc.resolve(at.to);
    return $to.depth > 0 ? $to.after(1) : at.to;
  };

  const emptyBlockRange = (at: Range): Range | null => {
    const $from = editor.state.doc.resolve(at.from);
    if ($from.depth === 0) return null;
    const node = $from.parent;
    if (node.type.name === "paragraph" && node.content.size === 0) {
      return { from: $from.before(), to: $from.after() };
    }
    return null;
  };

  const insert = async (mode: "replace" | "below") => {
    if (!range || !result.trim()) return;
    const { html, inline } = await toHtml(result);
    const at = currentRange(editor, range, relativeRef.current);
    const replace = mode === "replace" && range.from !== range.to;
    if (replace && textOf(editor, at) !== selectedText) {
      notifications.show({ color: "red", message: t("The selected text has been changed in the meantime. Use \"Insert below\" or select it again.") });
      return;
    }
    const chain = editor.chain().focus();
    if (replace) {
      chain.insertContentAt(at, html).run();
    } else {
      const empty = emptyBlockRange(at);
      const content = inline ? `<p>${html}</p>` : html;
      if (empty) chain.insertContentAt(empty, content).run();
      else chain.insertContentAt(blockEnd(at), content).run();
    }
    close();
  };

  if (!open || !enabled) return null;

  const hasSelection = !!selectedText.trim();
  const tooLong = selectedText.length > maxChars;
  const notice =
    status?.notice?.trim() ||
    (status?.level === "external"
      ? t("The marked text is sent to an external AI service. Do not use it for confidential content.")
      : t("The marked text is sent to the AI service of your organisation. The result is only a suggestion."));

  const panel = (
    <Paper
      ref={panelRef}
      shadow="lg"
      radius="md"
      withBorder
      className={classes.panel}
      style={{
        top: position?.top ?? 120,
        left: position?.left ?? 120,
        width: Math.min(PANEL_WIDTH, window.innerWidth - 32),
      }}
      role="dialog"
      aria-label={t("AI writing assistant")}
      data-libredoc-ai-menu
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest("input, textarea")) e.preventDefault();
      }}
    >
      {phase !== "idle" && (
        <div className={classes.result}>
          <ScrollArea.Autosize mah={280} type="auto">
            <Text size="sm" className={classes.resultText} aria-live="polite">
              {result}
            </Text>
            {phase === "running" && (
              <Group gap={6} mt={result ? 6 : 0}>
                <Loader size="xs" type="dots" />
                <Text size="xs" c="dimmed">
                  {t("AI is writing…")}
                </Text>
              </Group>
            )}
            {phase === "error" && (
              <Text size="sm" c="red">
                {error}
              </Text>
            )}
          </ScrollArea.Autosize>

          <Group gap="xs" mt="sm" justify="space-between" wrap="nowrap">
            {phase === "running" ? (
              <Button
                size="compact-sm"
                variant="default"
                leftSection={<IconPlayerStopFilled size={14} />}
                onClick={stop}
              >
                {t("Stop")}
              </Button>
            ) : (
              <Group gap="xs">
                {phase === "done" && hasSelection && (
                  <Button
                    size="compact-sm"
                    leftSection={<IconCheck size={14} />}
                    onClick={() => insert("replace")}
                  >
                    {t("Replace selection")}
                  </Button>
                )}
                {phase === "done" && (
                  <Button
                    size="compact-sm"
                    variant={hasSelection ? "default" : "filled"}
                    leftSection={<IconRowInsertBottom size={14} />}
                    onClick={() => insert("below")}
                  >
                    {hasSelection ? t("Insert below") : t("Insert")}
                  </Button>
                )}
              </Group>
            )}
            <Group gap={4} wrap="nowrap">
              {phase !== "running" && lastRequest.current && (
                <Tooltip label={t("Try again")} withinPortal>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={t("Try again")}
                    onClick={() => run(lastRequest.current!)}
                  >
                    <IconRefresh size={16} />
                  </ActionIcon>
                </Tooltip>
              )}
              {phase !== "running" && (
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={t("Back")}
                  onClick={reset}
                >
                  <IconArrowBackUp size={16} />
                </ActionIcon>
              )}
              <ActionIcon variant="subtle" color="gray" aria-label={t("Discard")} onClick={close}>
                <IconX size={16} />
              </ActionIcon>
            </Group>
          </Group>
        </div>
      )}

      {phase === "idle" && (
        <Stack gap={4}>
          <TextInput
            ref={inputRef}
            leftSection={<IconSparkles size={16} />}
            rightSection={
              <ActionIcon
                variant="subtle"
                disabled={!prompt.trim()}
                onClick={submitPrompt}
                aria-label={t("Send")}
              >
                <IconSend size={16} />
              </ActionIcon>
            }
            placeholder={
              hasSelection
                ? t("Tell the AI what to do with the selected text…")
                : t("Ask the AI to write something…")
            }
            value={prompt}
            onChange={(e) => setPrompt(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submitPrompt();
              }
            }}
          />

          {hasSelection ? (
            <>
              <Text size="xs" c={tooLong ? "red" : "dimmed"} px={4} pt={4}>
                {tooLong
                  ? t("The selected text is too long ({{count}} of {{max}} characters). Select less text.", {
                      count: selectedText.length,
                      max: maxChars,
                    })
                  : t("Selected text: {{count}} characters", { count: selectedText.length })}
              </Text>
              {TEXT_ACTIONS.map(({ action, label, icon: Icon }) => (
                <UnstyledButton
                  key={action}
                  className={classes.item}
                  disabled={tooLong}
                  onClick={() => runAction(action)}
                >
                  <Icon size={16} />
                  <span>{t(label)}</span>
                </UnstyledButton>
              ))}
              <Menu position="right-start" offset={4} withinPortal shadow="md">
                <Menu.Target>
                  <UnstyledButton className={classes.item} disabled={tooLong}>
                    <IconLanguage size={16} />
                    <span style={{ flex: 1 }}>{t("Translate")}</span>
                    <IconChevronRight size={14} />
                  </UnstyledButton>
                </Menu.Target>
                <Menu.Dropdown>
                  {LANGUAGES.map((language) => (
                    <Menu.Item
                      key={language}
                      onClick={() => runAction("translate", { language })}
                    >
                      {t(language)}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
            </>
          ) : (
            <UnstyledButton
              className={classes.item}
              disabled={!contextBefore().trim()}
              onClick={() => run({ action: "continue", text: contextBefore() })}
            >
              <IconPencil size={16} />
              <span>{t("Continue writing")}</span>
            </UnstyledButton>
          )}
          <Text size="xs" c="dimmed" px={4} pt={6}>
            {notice}
          </Text>
        </Stack>
      )}
    </Paper>
  );

  return createPortal(panel, document.body);
}
