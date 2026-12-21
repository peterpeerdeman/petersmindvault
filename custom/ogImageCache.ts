import fs from "fs"
import path from "path"
import { createHash } from "crypto"
import { FilePath, QUARTZ, joinSegments } from "../quartz/util/path"
import { QuartzEmitterPluginInstance } from "../quartz/plugins/types"
import { ProcessedContent } from "../quartz/plugins/vfile"

const CACHE_VERSION = "1" // bump to throw away every cached image

/**
 * Caches the social preview images of the og-image plugin (CustomOgImages) between builds.
 *
 * The plugin renders every image again on every build, one at a time (~0.2 s each, most of
 * the build). This wrapper reuses an image from .quartz-cache/og-images/<input dir hash> when
 * everything the image is drawn from is unchanged: the note's slug, frontmatter, description,
 * text (reading time) and the date it shows, plus quartz.config.yaml, static/icon.png and the
 * plugin's version. Only the other notes go to the plugin. Images no longer used are removed
 * from the cache.
 *
 * Only helps if .quartz-cache survives between builds (e.g. with actions/cache on CI).
 */
export function cacheOgImages(inner: QuartzEmitterPluginInstance): QuartzEmitterPluginInstance {
  return {
    ...inner,
    async *emit(ctx, content, resources) {
      // One cache per input directory, so building another one (e.g. npm run test:publish)
      // doesn't remove this one's images as unused.
      const cacheDir = path.resolve(
        ".quartz-cache",
        "og-images",
        hash(ctx.argv.directory).slice(0, 12),
      )
      await fs.promises.mkdir(cacheDir, { recursive: true })
      const global = globalKey()
      const used = new Set<string>()
      const misses: ProcessedContent[] = []
      const keyByOutput = new Map<string, string>()
      let hits = 0

      for (const page of content) {
        const data = page[1].data
        if (data.frontmatter?.socialImage !== undefined) continue // the plugin skips these too
        // Only the date the image shows: the others can change every build (e.g. "published").
        const dateType = data.defaultDateType
        const shownDate = dateType ? data.dates?.[dateType] : undefined
        const key = hash(
          global,
          JSON.stringify([
            data.slug,
            data.frontmatter,
            data.description,
            data.text,
            dateType,
            shownDate,
          ]),
        )
        used.add(key)
        const output = joinSegments(ctx.argv.output, `${data.slug}-og-image.webp`) as FilePath
        const cached = path.join(cacheDir, `${key}.webp`)
        if (fs.existsSync(cached)) {
          await fs.promises.mkdir(path.dirname(output), { recursive: true })
          await fs.promises.copyFile(cached, output)
          hits++
          yield output
        } else {
          misses.push(page)
          keyByOutput.set(path.resolve(output), key)
        }
      }

      // emit() returns either an array (via a promise) or an async generator
      const rendered = misses.length > 0 ? await inner.emit(ctx, misses, resources) : []
      for await (const output of rendered) {
        const key = keyByOutput.get(path.resolve(output))
        if (key) await fs.promises.copyFile(output, path.join(cacheDir, `${key}.webp`))
        yield output
      }

      let removed = 0
      for (const file of await fs.promises.readdir(cacheDir)) {
        if (!used.has(path.basename(file, ".webp"))) {
          await fs.promises.rm(path.join(cacheDir, file), { force: true })
          removed++
        }
      }
      console.log(
        `og-image cache: ${hits} reused, ${misses.length} rendered, ${removed} old images removed`,
      )
    },
  }
}

function globalKey(): string {
  const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file) : "")
  const pkg = path.resolve("node_modules", "@quartz-community", "og-image", "package.json")
  return hash(
    CACHE_VERSION,
    read(pkg),
    read(path.resolve("quartz.config.yaml")),
    read(joinSegments(QUARTZ, "static", "icon.png")),
  )
}

function hash(...parts: (string | Buffer)[]): string {
  const h = createHash("sha256")
  for (const part of parts) h.update(part).update("\0")
  return h.digest("hex").slice(0, 32)
}
