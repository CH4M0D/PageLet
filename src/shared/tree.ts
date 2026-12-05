/**
 * Builds nested page trees from flat database rows, and the URL path of each
 * page. Used by the admin tree, the public sidebar and prev/next links.
 *
 * Rows whose parent is missing from the input are dropped together with
 * their descendants. That is deliberate: the public site passes only
 * visible pages, so a published page under a draft parent disappears too,
 * instead of floating to the top level.
 */
export interface TreeRow {
  id: number;
  parentId: number | null;
  position: number;
  slug: string;
}

export type TreeNode<T extends TreeRow> = T & { children: TreeNode<T>[]; path: string[] };

export function buildTree<T extends TreeRow>(rows: readonly T[]): TreeNode<T>[] {
  const byParent = new Map<number | null, T[]>();
  for (const row of rows) {
    const siblings = byParent.get(row.parentId) ?? [];
    siblings.push(row);
    byParent.set(row.parentId, siblings);
  }

  const visit = (parentId: number | null, parentPath: string[], seen: Set<number>): TreeNode<T>[] =>
    (byParent.get(parentId) ?? [])
      .slice()
      .sort((a, b) => a.position - b.position || a.id - b.id)
      // `seen` guards against a cycle in corrupted data looping forever.
      .filter((row) => !seen.has(row.id))
      .map((row) => {
        const path = [...parentPath, row.slug];
        const next = new Set(seen).add(row.id);
        return { ...row, path, children: visit(row.id, path, next) };
      });

  return visit(null, [], new Set());
}

/** Depth-first order: the reading order used for prev/next links. */
export function flattenTree<T extends TreeRow>(nodes: readonly TreeNode<T>[]): TreeNode<T>[] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.children)]);
}

/** Ids of a node and everything below it. */
export function subtreeIds<T extends TreeRow>(
  nodes: readonly TreeNode<T>[],
  id: number,
): Set<number> {
  const found = flattenTree(nodes).find((node) => node.id === id);
  return new Set(found ? flattenTree([found]).map((node) => node.id) : []);
}

/** Finds a node by its slugs, e.g. ['linux', 'permissions']. */
export function findByPath<T extends TreeRow>(
  nodes: readonly TreeNode<T>[],
  slugs: readonly string[],
): TreeNode<T> | undefined {
  let level: readonly TreeNode<T>[] = nodes;
  let found: TreeNode<T> | undefined;
  for (const slug of slugs) {
    found = level.find((node) => node.slug === slug);
    if (!found) return undefined;
    level = found.children;
  }
  return found;
}
