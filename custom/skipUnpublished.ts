import fs from "fs"
import path from "path"
import { isMainThread } from "worker_threads"
import { convertPathToPattern } from "globby"
import YAML from "yaml"
import { QuartzConfig } from "../quartz/cfg"
import { glob } from "../quartz/util/glob"

/**
 * Speeds up `quartz build` by not parsing notes that certainly won't be published.
 *
 * Quartz parses every note and only then drops the unpublished ones (the publish filters in
 * custom/publish.ts), and in this vault most notes are unpublished. Before the build this reads
 * only the frontmatter of each note and adds the notes without `publish: true` to ignorePatterns.
 *
 * It can only leave notes out, never publish more: the publish filters still run on everything
 * that is parsed. When in doubt (no clear frontmatter, YAML it can't read, an unusual value,
 * `--serve`), a note is kept and the filters decide, as before.
 */
export async function skipUnpublishedNotes(config: QuartzConfig): Promise<void> {
  if (!isMainThread) return // parse workers load this config too, but don't glob
  const args = process.argv.slice(2)
  if (args[0] !== "build" || args.includes("--serve") || args.includes("--watch")) return
  if (process.env.QUARTZ_PARSE_ALL === "1") return

  const directory = directoryArg(args)
  const ignore = config.configuration.ignorePatterns
  const notes = (await glob("**/*.md", directory, ignore)).sort()
  const skip = notes.filter((note) => certainlyUnpublished(path.join(directory, note)))
  ignore.push(...skip.map((note) => convertPathToPattern(note)))
  console.log(`Skipping ${skip.length} of ${notes.length} notes without publish: true`)
}

/** --directory / -d as the Quartz CLI reads it (default: content). */
function directoryArg(args: string[]): string {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === "-d" || arg === "--directory") return args[i + 1] ?? "content"
    if (arg.startsWith("--directory=")) return arg.slice("--directory=".length)
    if (arg.startsWith("-d=")) return arg.slice(3)
  }
  return "content"
}

/** True only when the note's frontmatter is plain YAML and clearly lacks publish: true. */
export function certainlyUnpublished(file: string): boolean {
  let text: string
  try {
    text = fs.readFileSync(file, "utf8")
  } catch {
    return false
  }
  if (!text.startsWith("---")) {
    // No frontmatter means not published, unless "publish" shows up somewhere unexpected
    return !/publish/i.test(text.slice(0, 4096))
  }
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text)
  if (!match) return false
  let data: unknown
  try {
    data = YAML.parse(match[1], { schema: "core" })
  } catch {
    return false
  }
  if (data === null || data === undefined) return true // empty frontmatter
  if (typeof data !== "object" || Array.isArray(data)) return false
  if (!("publish" in data)) return true
  const publish = (data as Record<string, unknown>).publish
  return publish === false || publish === null || publish === "false"
}
