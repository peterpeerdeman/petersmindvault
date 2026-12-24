import { QuartzComponent, QuartzComponentProps } from "../quartz/components/types"

type HastNode = { type: string; properties?: Record<string, unknown>; children?: HastNode[] }

/** True if the rendered page contains an Obsidian `> [!ai]` callout. */
function hasAiCallout(node: HastNode | undefined): boolean {
  if (!node) return false
  // hast spells data-* attributes as dataCallout, but obsidian-flavored-markdown 2.6 sets
  // "data-callout" directly: accept both.
  const props = node.properties
  if (node.type === "element" && (props?.dataCallout === "ai" || props?.["data-callout"] === "ai"))
    return true
  return (node.children ?? []).some(hasAiCallout)
}

/** Small "AI-generated" badge under the title of pages that contain an [!ai] callout. */
const AiBadge: QuartzComponent = ({ tree, displayClass }: QuartzComponentProps) => {
  if (!hasAiCallout(tree as HastNode)) return null
  return (
    <p
      class={`ai-badge ${displayClass ?? ""}`}
      title="Parts of this note were written by AI and are marked as such"
    >
      <span class="ai-badge-icon" aria-hidden="true"></span>
      Contains AI-generated text
    </p>
  )
}

AiBadge.css = `
.ai-badge {
  --color: #a21caf;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0 0 0.75rem;
  padding: 0.1rem 0.6rem;
  border: 1px solid color-mix(in srgb, var(--color) 27%, transparent);
  border-radius: 999px;
  background-color: color-mix(in srgb, var(--color) 6%, transparent);
  color: var(--color);
  font-size: 0.85rem;
  font-weight: 600;
}
:root[saved-theme="dark"] .ai-badge {
  --color: #e879f9;
}
.ai-badge-icon {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  background-color: var(--color);
  -webkit-mask: var(--callout-icon-ai) center / 14px no-repeat;
  mask: var(--callout-icon-ai) center / 14px no-repeat;
}
`

export default AiBadge
