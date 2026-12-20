// LibreDoc (AGPL-3.0).
import { useParams, Navigate, Link } from "react-router-dom";
import { ErrorBoundary } from "react-error-boundary";
import { useAtomValue } from "jotai";
import { Button, Loader } from "@mantine/core";
import { IconAlertTriangle, IconLock } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { useAiChatStatus } from "@/libredoc/ai/hooks/use-ai-allowed";
import AiChatLayout from "../components/ai-chat-layout";
import classes from "../styles/ai-chat.module.css";

export default function AiChat() {
  const { t } = useTranslation();
  const { chatId } = useParams<{ chatId: string }>();
  const workspace = useAtomValue(workspaceAtom);
  const status = useAiChatStatus();

  if (workspace?.settings?.ai?.chat !== true) return <Navigate to="/home" replace />;
  if (!status) return <Loader size="sm" m="xl" />;
  if (!status.chatReady) {
    return (
      <EmptyState
        icon={IconLock}
        title={t("You can't use the AI chat")}
        description={t("Ask an administrator for the right “Use the AI writing assistant”.")}
        action={
          <Button component={Link} to="/home" variant="default" size="sm" mt="xs">
            {t("Home")}
          </Button>
        }
      />
    );
  }

  return (
    <div className={classes.layout}>
      <DocumentTitle title={t("AI Chat")} />
      <ErrorBoundary
        resetKeys={[chatId]}
        fallbackRender={({ resetErrorBoundary }) => (
          <EmptyState
            icon={IconAlertTriangle}
            title={t("Failed to load chat. An error occurred.")}
            action={
              <Button variant="default" size="sm" mt="xs" onClick={resetErrorBoundary}>
                {t("Try again")}
              </Button>
            }
          />
        )}
      >
        <AiChatLayout />
      </ErrorBoundary>
    </div>
  );
}
