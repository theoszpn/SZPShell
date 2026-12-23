// The simulated projects: the real detection (core) over the invented folders.
import type { ProjectsApi } from "@szpshell/core/api";
import { detectProject, mergeChosen } from "@szpshell/core/projects/detect";
import { isSimulatedMac } from "./macos";
import type { Project } from "@szpshell/core/types";
import { folder, list, readText } from "./disk";
import { freePort, portHolder } from "./ports";
import { readJson, writeJson } from "./storage";

/** What "Find projects" proposes. */
const DISCOVERABLE = ["C:\\Projets\\meteo", "C:\\Projets\\carnet", "C:\\Projets\\jardin-connecte\\firmware"];

function detect(path: string) {
  const join = (relative: string) => `${path}\\${relative.replace(/\//g, "\\")}`;
  const os = isSimulatedMac() ? "macos" : "windows";
  return detectProject({
    entries: (list(path) ?? []).map((e) => ({ name: e.name, dir: e.dir })),
    read: (relative) => readText(join(relative)),
    exists: (relative) => {
      const full = join(relative);
      const parent = full.slice(0, full.lastIndexOf("\\"));
      return (list(parent) ?? []).some((e) => e.path.toLowerCase() === full.toLowerCase());
    },
  }, os);
}

const nameOf = (path: string) => path.split("\\").pop()!;
const stored = () => readJson<Project[]>("projects", []);
const keep = (projects: Project[]) => writeJson("projects", projects);

export function createProjects(endTree: (terminalId: string) => boolean): ProjectsApi {
  return {
    list: async () => stored(),
    async add(path) {
      const known = folder(path);
      if (!known) return null;
      const projects = stored();
      const found = projects.find((p) => p.path === known);
      if (found) return found;
      const project: Project = { id: `p-${Date.now().toString(36)}-${projects.length}`, path: known, name: nameOf(known), ...detect(known), chosen: [], groups: [], addedAt: Date.now() };
      keep([...projects, project]);
      return project;
    },
    async refresh(id) {
      const projects = stored();
      const before = projects.find((p) => p.id === id);
      if (!before || !folder(before.path)) return null;
      const found = detect(before.path);
      const next: Project = { ...before, ...found, chosen: before.chosen.length ? mergeChosen(found.detected, before.chosen) : [], mainActionId: before.mainActionId ?? found.mainActionId };
      keep(projects.map((p) => (p.id === id ? next : p)));
      return next;
    },
    async save(project) {
      keep(stored().map((p) => (p.id === project.id ? project : p)));
    },
    async remove(id) {
      keep(stored().filter((p) => p.id !== id));
    },
    async discover() {
      const added = new Set(stored().map((p) => p.path));
      return DISCOVERABLE.filter((path) => !added.has(path)).map((path) => ({ path, name: nameOf(path), types: detect(path).types }));
    },
    async portUser(port) {
      const holder = portHolder(port);
      return holder ? { port, pid: holder.pid, name: holder.name, startedAt: holder.startedAt, system: false } : null;
    },
    probe: async (url) => portHolder(Number(new URL(url).port || (url.startsWith("https:") ? 443 : 80))) !== undefined,
    endTree: async (terminalId) => endTree(terminalId),
    async endPortUser(port, pid) {
      const holder = portHolder(port);
      if (!holder || holder.pid !== pid) return false;
      holder.end();
      freePort(port);
      return true;
    },
  };
}
