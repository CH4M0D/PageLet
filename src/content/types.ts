/**
 * Shapes shared by the content renderer and the block definitions.
 *
 * Page content is stored as Tiptap/ProseMirror JSON: a tree of nodes, where
 * text nodes carry marks (bold, link…). The renderer never trusts this JSON:
 * it may have been edited by hand, imported, or sent by a modified client.
 */
import type { VideoProvider } from './video.js';

export interface Mark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: Mark[];
}

export interface TocEntry {
  id: string;
  text: string;
  level: number;
}

export const CALLOUT_KINDS = ['info', 'tip', 'warning', 'danger'] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

/** Words the renderer writes into the page itself, in the site's language. */
export interface RenderLabels {
  anchor: string;
  callout: Record<CalloutKind, string>;
  video: {
    /** "Play video" */
    play: string;
    /** "Plays from YouTube, which may set cookies." for each site. */
    notice: Record<VideoProvider, string>;
  };
}

/** Turns code into highlighted HTML, or returns undefined to show it plain. */
export type Highlighter = (code: string, language: string) => string | undefined;

export interface RenderContext {
  labels: RenderLabels;
  highlight: Highlighter | undefined;
  /** Renders a node's children (escaping, limits and allow-list included). */
  children(node: DocNode): string;
  /** Plain text of a node, e.g. for heading ids. */
  text(node: DocNode): string;
  /** A unique id for a heading; also records it for the table of contents. */
  addHeading(text: string, level: number): string;
}

export interface MarkdownContext {
  /** The node's child blocks as Markdown, separated by blank lines. */
  blocks(node: DocNode): string;
  /** The node's inline content (text, marks, line breaks) as Markdown. */
  inline(node: DocNode): string;
  /** Plain text of a node. */
  text(node: DocNode): string;
}

export interface BlockSpec {
  type: string;
  /** Block-level nodes get line breaks between them in the plain-text output. */
  block: boolean;
  render(node: DocNode, ctx: RenderContext): string;
  /**
   * The node as Markdown (see markdown-export.ts). Without it, a block
   * exports its children, and an inline node exports nothing.
   */
  markdown?(node: DocNode, ctx: MarkdownContext): string;
}

export interface MarkSpec {
  type: string;
  /** Returns opening and closing tags, or undefined to drop the mark (keeping the text). */
  wrap(mark: Mark): [string, string] | undefined;
}

/** Reads a string attribute, or returns the fallback. */
export function attrString(
  node: { attrs?: Record<string, unknown> },
  name: string,
  fallback = '',
): string {
  const value = node.attrs?.[name];
  return typeof value === 'string' ? value : fallback;
}

/** Reads an integer attribute clamped to [min, max], or returns the fallback. */
export function attrInt(
  node: { attrs?: Record<string, unknown> },
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = node.attrs?.[name];
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
