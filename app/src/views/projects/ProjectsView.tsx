// Projects (SPEC 9): start an app without remembering its command. Nothing runs before a click.
import { FolderPlus, FolderSearch, FolderTree, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { EmptyState, ErrorState, Skeleton } from "../../components/Feedback";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import { platform } from "../../platform";
import { useProjects } from "../../state/projects";
import { useUi } from "../../state/ui";
import page from "../Page.module.css";
import { ProjectCard } from "./ProjectCard";
import styles from "./projects.module.css";

type Found = Awaited<ReturnType<typeof platform.projects.discover>>;

export function ProjectsView() {
  const loaded = useProjects((s) => s.loaded);
  const list = useProjects((s) => s.list);
  const [found, setFound] = useState<Found | "loading" | "failed" | null>(null);
  useEffect(() => void useProjects.getState().load(), []);

  const add = async () => {
    const folder = await platform.files.pickFolder().catch(() => null);
    if (!folder) return;
    if (!(await useProjects.getState().add(folder))) useUi.getState().fail(t("projects.addFailed"));
  };
  // The answer of a list closed, or asked again, before it came is ignored: it must not reopen it.
  const asked = useRef(0);
  const discover = () => {
    const request = ++asked.current;
    const show = (value: Found | "failed") => request === asked.current && setFound(value);
    setFound("loading");
    void platform.projects.discover().then(show, () => show("failed"));
  };
  const closeFound = () => {
    asked.current++;
    setFound(null);
  };
  const accept = async (path: string) => {
    if (!(await useProjects.getState().add(path))) return useUi.getState().fail(t("projects.addFailed"));
    setFound((f) => (Array.isArray(f) ? f.filter((x) => x.path !== path) : f));
  };

  const buttons = (
    <span className={styles.buttons}>
      <Button icon={<FolderSearch />} data-testid="discover-projects" onClick={discover}>
        {t("projects.discover")}
      </Button>
      <Button variant="primary" icon={<FolderPlus />} data-testid="add-project" onClick={() => void add()}>
        {t("projects.add")}
      </Button>
    </span>
  );

  return (
    <div className={styles.view} data-testid="view-projects">
      <header className={styles.head}>
        <h1 className={page.title}>{t("projects.title")}</h1>
        {loaded === "ready" && list.length > 0 && buttons}
      </header>
      {loaded === "loading" && <Skeleton lines={5} />}
      {loaded === "failed" && <ErrorState title={t("projects.failed")} action={<Button onClick={() => void useProjects.getState().load()}>{t("action.retry")}</Button>} />}
      {loaded === "ready" && list.length === 0 && (
        <EmptyState icon={<FolderTree />} title={t("projects.empty.title")} action={buttons}>
          {t("projects.empty.body")}
        </EmptyState>
      )}
      {list.length > 0 && (
        <div className={styles.cards}>
          {list.map((project, index) => (
            <ProjectCard key={project.id} project={project} first={index === 0} />
          ))}
        </div>
      )}
      {found !== null && (
        <Modal title={t("projects.discover")} onClose={closeFound} testId="discover-list">
          {found === "loading" && <Skeleton lines={3} />}
          {found === "failed" && <p role="alert">{t("projects.failed")}</p>}
          {Array.isArray(found) && found.length === 0 && <p>{t("projects.discover.none")}</p>}
          {Array.isArray(found) && (
            <ul className={styles.rows}>
              {found.map((each) => (
                <li key={each.path}>
                  <span className={styles.name}>
                    <strong>{each.name}</strong>
                    <small title={each.path}>{middlePath(each.path, 52)}</small>
                  </span>
                  <span className={styles.types}>{each.types.join(" · ")}</span>
                  <Button size="s" icon={<Plus />} onClick={() => void accept(each.path)}>
                    {t("projects.accept")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </div>
  );
}
