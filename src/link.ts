import { lstatSync, readlinkSync, rmdirSync, symlinkSync, unlinkSync } from "node:fs";
import path from "node:path";

type PathApi = Pick<typeof path, "isAbsolute" | "relative" | "resolve" | "dirname">;

/** Windows needs admin rights or Developer Mode for a directory symlink, but not for a junction. */
export function dirLinkType(platform: NodeJS.Platform = process.platform): "junction" | "dir" {
  return platform === "win32" ? "junction" : "dir";
}

/** readlink on a Windows junction can return a `\\?\` long-path prefix that `path.resolve` does not remove. */
export function stripLongPathPrefix(target: string): string {
  return target.replace(/^\\\\\?\\(UNC\\)?/, (_, unc: string | undefined) => (unc ? "\\\\" : ""));
}

/** True when `child` is `root` or inside it; a sibling such as `.claude-old` does not count. */
export function isInside(child: string, root: string, p: PathApi = path): boolean {
  const rel = p.relative(p.resolve(root), p.resolve(child));
  return rel === "" || (rel.split(/[\\/]/)[0] !== ".." && !p.isAbsolute(rel));
}

/** Where a link points, or undefined when `link` is not a symlink or junction. */
export function linkTarget(link: string): string | undefined {
  try {
    if (!lstatSync(link).isSymbolicLink()) return undefined;
    return path.resolve(path.dirname(link), stripLongPathPrefix(readlinkSync(link)));
  } catch {
    return undefined;
  }
}

/** True when `link` is a symlink or junction that points inside one of `roots`. */
export function isLinkInto(link: string, roots: readonly string[]): boolean {
  const target = linkTarget(link);
  return target !== undefined && roots.some((root) => isInside(target, root));
}

/** Links the directory `source` at `target`. Junctions need an absolute source. */
export function linkDir(source: string, target: string): void {
  symlinkSync(path.resolve(source), target, dirLinkType());
}

/** Removes a symlink or junction, never what it points at. Windows refuses unlink on a directory link. */
export function removeLink(link: string): void {
  try {
    unlinkSync(link);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EPERM" && code !== "EISDIR") throw error;
    rmdirSync(link);
  }
}
