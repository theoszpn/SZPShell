// The Claude Code control room is built in this folder. For now: what will appear here.
import { Bot } from "lucide-react";
import { EmptyState } from "../../components/Feedback";
import { t } from "../../i18n";
import page from "../Page.module.css";

export function ClaudeView() {
  return (
    <div className={page.column} data-testid="view-claude">
      <h1 className={page.title}>{t("claude.title")}</h1>
      <EmptyState icon={<Bot />} title={t("claude.empty.title")}>
        {t("claude.empty.body")}
      </EmptyState>
    </div>
  );
}
