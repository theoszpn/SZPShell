// Where a new shell starts. A folder that was asked for is used or refused, never replaced: a
// project's command must not run somewhere else (SPEC 9). Only "no folder asked" has a fallback.

/** The message is the error's type: it is what crosses from the host to the window. */
export const FOLDER_NOT_FOUND = "folder-not-found";

export function startingFolder(requested: string | null | undefined, fallbacks: Array<string | null>, home: string, isFolder: (folder: string) => boolean): string {
  if (requested !== null && requested !== undefined && requested !== "") {
    if (!isFolder(requested)) throw new Error(FOLDER_NOT_FOUND);
    return requested;
  }
  return fallbacks.find((folder): folder is string => !!folder && isFolder(folder)) ?? home;
}
