// LibreDoc (AGPL-3.0).
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { IconFileDescription } from "@tabler/icons-react";
import { sourcePath } from "../utils/render-answer";
import type { ChatSource } from "../types/ai-chat.types";
import classes from "../styles/ai-chat.module.css";

export default function ChatSources({ sources }: { sources: ChatSource[] }) {
  const { t } = useTranslation();
  if (sources.length === 0) return null;
  return (
    <nav className={classes.sources} aria-label={t("Sources")}>
      <h3 className={classes.sourcesTitle}>{t("Sources")}</h3>
      <ol className={classes.sourceList}>
        {sources.map((source, i) => (
          <li key={source.id}>
            <Link to={sourcePath(source)} className={classes.sourceLink} title={source.title}>
              <span aria-hidden>{i + 1}</span>
              {source.icon ? <span aria-hidden>{source.icon}</span> : <IconFileDescription size={14} aria-hidden />}
              <span className={classes.sourceTitle}>{source.title}</span>
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
