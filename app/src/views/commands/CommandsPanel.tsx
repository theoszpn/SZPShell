// The Commands panel is built in this folder. For now: what will appear here.
import { Command } from "lucide-react";
import { EmptyState } from "../../components/Feedback";
import { t } from "../../i18n";
import { SidePanel } from "../../shell/SidePanel";

export function CommandsPanel() {
  return (
    <SidePanel title={t("commands.title")} testId="panel-commands">
      <EmptyState icon={<Command />} title={t("commands.empty.title")}>
        {t("commands.empty.body")}
      </EmptyState>
    </SidePanel>
  );
}
