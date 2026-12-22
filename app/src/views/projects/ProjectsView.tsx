// The Projects view is built in this folder. For now: what will appear here.
import { FolderTree } from "lucide-react";
import { EmptyState } from "../../components/Feedback";
import { t } from "../../i18n";
import page from "../Page.module.css";

export function ProjectsView() {
  return (
    <div className={page.column} data-testid="view-projects">
      <h1 className={page.title}>{t("projects.title")}</h1>
      <EmptyState icon={<FolderTree />} title={t("projects.empty.title")}>
        {t("projects.empty.body")}
      </EmptyState>
    </div>
  );
}
