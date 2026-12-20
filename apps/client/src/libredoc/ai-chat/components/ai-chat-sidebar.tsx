// LibreDoc (AGPL-3.0).
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ActionIcon, Button, Loader, Menu, Text, TextInput, Tooltip } from "@mantine/core";
import { modals } from "@mantine/modals";
import { IconDots, IconPencil, IconPlus, IconSearch, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useChatsQuery, useDeleteChatMutation, useUpdateChatTitleMutation } from "../queries/ai-chat-query";
import { groupChatsByAge } from "../utils/group-chats-by-age";
import type { AiChat } from "../types/ai-chat.types";
import classes from "../styles/ai-chat.module.css";

function RenameForm({ initial, onSave }: { initial: string; onSave: (title: string) => void }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) {
          onSave(title.trim());
          modals.closeAll();
        }
      }}
    >
      <TextInput label={t("Title")} data-autofocus maxLength={80} value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
      <Button type="submit" mt="md" fullWidth disabled={!title.trim()}>
        {t("Save")}
      </Button>
    </form>
  );
}

export default function AiChatSidebar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { chatId } = useParams<{ chatId: string }>();
  const [search, setSearch] = useState("");
  const query = useChatsQuery();
  const del = useDeleteChatMutation();
  const rename = useUpdateChatTitleMutation();

  const chats = query.data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? chats.filter((c) => (c.title ?? "").toLowerCase().includes(q)) : chats;
  }, [chats, search]);
  const groups = useMemo(() => groupChatsByAge(filtered, t), [filtered, t]);

  const askDelete = (chat: AiChat) =>
    modals.openConfirmModal({
      title: t("Delete chat"),
      centered: true,
      children: (
        <Text size="sm">
          {t("Are you sure you want to delete '{{title}}'? This action cannot be undone.", { title: chat.title || t("Untitled") })}
        </Text>
      ),
      labels: { confirm: t("Delete"), cancel: t("Cancel") },
      confirmProps: { color: "red" },
      onConfirm: () =>
        del.mutate(chat.id, {
          onSuccess: () => {
            if (chatId === chat.id) navigate("/ai");
          },
        }),
    });

  const askRename = (chat: AiChat) =>
    modals.open({
      title: t("Rename chat"),
      centered: true,
      children: <RenameForm initial={chat.title ?? ""} onSave={(title) => rename.mutate({ chatId: chat.id, title })} />,
    });

  return (
    <div className={classes.sidebar}>
      <div className={classes.sidebarHeader}>
        <h2 className={classes.sidebarTitle}>{t("AI Chat")}</h2>
        <Tooltip label={t("New chat")} openDelay={250} withArrow>
          <ActionIcon component={Link} to="/ai" variant="subtle" color="gray" aria-label={t("New chat")}>
            <IconPlus size={18} />
          </ActionIcon>
        </Tooltip>
      </div>

      <TextInput
        placeholder={t("Search chats...")}
        aria-label={t("Search chats")}
        leftSection={<IconSearch size={14} />}
        size="xs"
        value={search}
        onChange={(e) => setSearch(e.currentTarget.value)}
      />

      <nav className={classes.chatList} aria-label={t("Chat history")}>
        {query.isLoading && <Loader size="xs" mx="auto" mt="md" />}
        {!query.isLoading && filtered.length === 0 && (
          <div className={classes.chatListEmpty}>{search.trim() ? t("No chats found") : t("No conversations yet")}</div>
        )}
        {groups.map((group) => (
          <div key={group.key} className={classes.chatGroup}>
            <h3 className={classes.chatGroupLabel}>{group.label}</h3>
            {group.chats.map((chat) => (
              <div key={chat.id} className={classes.chatItem} data-active={chat.id === chatId || undefined}>
                <Link to={`/ai/chat/${chat.id}`} className={classes.chatItemLink} aria-current={chat.id === chatId ? "page" : undefined}>
                  {chat.title || t("Untitled")}
                </Link>
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t("Chat options")}>
                      <IconDots size={16} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconPencil size={14} />} onClick={() => askRename(chat)}>
                      {t("Rename")}
                    </Menu.Item>
                    <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => askDelete(chat)}>
                      {t("Delete")}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </div>
            ))}
          </div>
        ))}
      </nav>
    </div>
  );
}
