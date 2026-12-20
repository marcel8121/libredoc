import { useAtomValue } from "jotai";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import ChatInput from "@/ee/ai-chat/components/chat-input";
import { useAiChatAllowed } from "@/libredoc/ai/hooks/use-ai-allowed";
import classes from "./home-ai-prompt.module.css";

export type HomeAiPromptInitialState = {
  initialContent: string;
};

export default function HomeAiPrompt() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const workspace = useAtomValue(workspaceAtom);

  const aiChatEnabled = useAiChatAllowed();
  if (!aiChatEnabled) return null;

  const handleSend = (content: string) => {
    if (!content.trim()) return;
    const state: HomeAiPromptInitialState = { initialContent: content };
    navigate("/ai", { state });
  };

  return (
    <div className={classes.wrapper}>
      <h1 className={classes.heading}>
        {t("Welcome to {{name}}", { name: workspace?.name ?? "Docmost" })}
      </h1>
      <div className={classes.subtitle}>
        {t("Answers come only from pages you may read. They show the pages they are based on.")}
      </div>

      <div className={classes.inputContainer}>
        <ChatInput
          isStreaming={false}
          onSend={handleSend}
          onStop={() => {}}
          placeholder={t("Ask a question about your wiki")}
          autofocus={false}
        />
      </div>
    </div>
  );
}
