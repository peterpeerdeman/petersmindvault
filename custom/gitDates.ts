import fs from "fs"
import path from "path"
import { execFileSync } from "child_process"
import { styleText } from "util"
import { QuartzTransformerPluginInstance } from "../quartz/plugins/types"

/**
 * Git-based created/modified dates for notes in the vault's own git repository.
 *
 * Replaces the "git" source of the CreatedModifiedDate plugin (configured with
 * `priority: [frontmatter]`), which resolves note paths relative to the working directory
 * instead of the vault repository and finds no history when `content` is a symlink.
 *
 * Frontmatter `created` / `modified` win; otherwise both use the note's last commit date
 * (as the v4 fork did). Must run after CreatedModifiedDate, so it is appended last.
 *
 * The dates come from a single `git log` over the whole history, read once per worker
 * thread. Looking up each note separately walks the history once per note, which took
 * most of the build time on a vault with ~1800 notes.
 */
export const GitDates = (): QuartzTransformerPluginInstance => ({
  name: "GitDates",
  markdownPlugins(ctx) {
    let workdir: string | undefined
    let lastCommit: Map<string, number> | undefined
    try {
      workdir = git(fs.realpathSync(ctx.argv.directory), "rev-parse", "--show-toplevel").trim()
      lastCommit = lastCommitDates(workdir)
    } catch {
      console.log(
        styleText(
          "yellow",
          `\nWarning: no git repository for ${ctx.argv.directory}, dates fall back to build time`,
        ),
      )
    }

    return [
      () => (_tree, file) => {
        const dates = file.data.dates
        if (!dates || !workdir || !lastCommit || !file.data.filePath) return

        const fullPath = fs.realpathSync(path.resolve(file.data.filePath))
        const gitDate = lastCommit.get(path.relative(workdir, fullPath).split(path.sep).join("/"))
        if (gitDate === undefined) return // not committed yet: keep the frontmatter / build-time dates

        const frontmatter: Record<string, unknown> = file.data.frontmatter ?? {}
        if (frontmatter.modified === undefined) dates.modified = new Date(gitDate)
        if (frontmatter.created === undefined) dates.created = new Date(gitDate)
      },
    ]
  },
})

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, "-c", "core.quotepath=off", ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 30,
  })
}

/** Path (relative to the repository root) → date of the newest commit that touched it, in ms. */
function lastCommitDates(workdir: string): Map<string, number> {
  const dates = new Map<string, number>()
  // Newest commit first; each commit is "\0<committer timestamp>\n<path>\n<path>…".
  const log = git(workdir, "log", "--format=%x00%ct", "--name-only", "--no-renames")
  for (const commit of log.split("\0").slice(1)) {
    const [timestamp, ...paths] = commit.split("\n")
    for (const p of paths) {
      if (p && !dates.has(p)) dates.set(p, Number(timestamp) * 1000)
    }
  }
  return dates
}
