// The Folders panel is built in this folder. For now: what will appear here.
import { FolderOpen } from "lucide-react";
import { EmptyState } from "../../components/Feedback";
import { t } from "../../i18n";
import { SidePanel } from "../../shell/SidePanel";

export function FoldersPanel() {
  return (
    <SidePanel title={t("folders.title")} testId="panel-folders">
      <EmptyState icon={<FolderOpen />} title={t("folders.empty.title")}>
        {t("folders.empty.body")}
      </EmptyState>
    </SidePanel>
  );
}
