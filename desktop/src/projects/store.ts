// The added projects, in userData. Detection fills them; the window only changes the user's choices.
import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { detectProject, mergeChosen } from "@szpshell/core/projects/detect.ts";
import type { Project } from "@szpshell/core/types";
import { OS } from "../os";
import type { Storage } from "../storage";
import * as check from "../validate";
import { folderView } from "./view";

const MAX_PROJECTS = 500;
const MAX_LOOKED = 4000;
const MAX_FOUND = 100;

/** A file or folder that says "this is a project", and the kind it suggests. */
const MARKERS: Array<[RegExp, string]> = [
  [/^package\.json$/i, "node"],
  [/^(pyproject\.toml|requirements\.txt)$/i, "python"],
  [/^(docker-)?compose\.ya?ml$/i, "docker"],
  [/^platformio\.ini$/i, "platformio"],
  [/\.ino$/i, "arduino"],
  [/^makefile$/i, "make"],
];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class Projects {
  private cache: Project[] | null = null;

  constructor(
    private readonly storage: Storage,
    private readonly changed: () => void = () => undefined,
  ) {}

  async list(): Promise<Project[]> {
    if (!this.cache) {
      const stored = await this.storage.read("projects");
      this.cache ??= (Array.isArray(stored) ? stored : []).flatMap((item) => {
        try {
          return [check.project(item)];
        } catch {
          return [];
        }
      });
    }
    return this.cache;
  }

  private async store(projects: Project[]): Promise<void> {
    this.cache = projects;
    this.changed();
    await this.storage.write("projects", projects);
  }

  private detect(folder: string) {
    const view = folderView(folder);
    return view ? detectProject(view, OS) : null;
  }

  async add(folder: string): Promise<Project | null> {
    const projects = await this.list();
    const known = projects.find((p) => same(p.path, folder));
    if (known) return this.refresh(known.id);
    const found = this.detect(folder);
    if (!found || projects.length >= MAX_PROJECTS) return null;
    const project: Project = { id: `p-${randomUUID()}`, path: folder, name: path.basename(folder) || folder, ...found, chosen: [], groups: [], addedAt: Date.now() };
    await this.store([...projects, project]);
    return project;
  }

  async refresh(id: string): Promise<Project | null> {
    const projects = await this.list();
    const old = projects.find((p) => p.id === id);
    const found = old && this.detect(old.path);
    if (!old || !found) return null;
    const chosen = old.chosen.length > 0 ? mergeChosen(found.detected, old.chosen) : [];
    const all = chosen.length > 0 ? chosen : found.detected;
    const mainActionId = all.some((a) => a.id === old.mainActionId) ? old.mainActionId : found.mainActionId;
    const project: Project = { ...old, ...found, chosen, mainActionId };
    await this.store(projects.map((p) => (p.id === id ? project : p)));
    return project;
  }

  /** The user's choices for a project that exists. Its folder and what was detected stay ours. */
  async save(value: Project): Promise<void> {
    const projects = await this.list();
    const old = projects.find((p) => p.id === value.id);
    if (!old) return;
    const project: Project = { ...old, name: value.name, chosen: value.chosen, groups: value.groups, mainActionId: value.mainActionId };
    await this.store(projects.map((p) => (p.id === old.id ? project : p)));
  }

  async remove(id: string): Promise<void> {
    const projects = await this.list();
    await this.store(projects.filter((p) => p.id !== id));
  }

  /** Forgets everything (Settings, stored data). */
  reset(): void {
    this.cache = null;
    this.changed();
  }

  /** Folders among the indexed ones that look like projects and are not added. */
  async discover(folders: string[]): Promise<Array<{ path: string; name: string; types: string[] }>> {
    const added = new Set((await this.list()).map((p) => p.path.toLowerCase()));
    const out: Array<{ path: string; name: string; types: string[] }> = [];
    const candidates = folders.slice(0, MAX_LOOKED);
    for (let i = 0; i < candidates.length && out.length < MAX_FOUND; i += 32) {
      const looked = await Promise.all(
        candidates.slice(i, i + 32).map(async (folder) => {
          const names = await readdir(folder).catch(() => []);
          const types = MARKERS.filter(([marker]) => names.some((n) => marker.test(n))).map(([, type]) => type);
          return types.length > 0 && !added.has(folder.toLowerCase()) ? { path: folder, name: path.basename(folder), types } : null;
        }),
      );
      for (const found of looked) {
        // A folder inside a project already found is part of it.
        if (found && out.length < MAX_FOUND && !out.some((o) => found.path.toLowerCase().startsWith(`${o.path.toLowerCase()}${path.sep}`))) out.push(found);
      }
    }
    return out;
  }
}
