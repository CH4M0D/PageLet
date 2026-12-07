/**
 * Admin screens for pages: the page tree of a space, creating pages, the
 * page details screen (with publish/unpublish and a draft preview), moving
 * and deleting. The block editor (Phase 4) adds /admin/pages/:id/edit.
 */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { AppError, badRequest } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, keepValues, type FieldErrors } from '../../shared/forms.js';
import type { DocNode } from '../../content/types.js';
import type { Clock } from '../../shared/time.js';
import { flattenTree, type TreeNode } from '../../shared/tree.js';
import { currentUser } from '../auth/session.js';
import { idParam } from '../spaces/spaces.schemas.js';
import type { SpacesService } from '../spaces/spaces.service.js';
import { pageState } from './page-state.js';
import type { Page, PageSummary } from './pages.repository.js';
import type { TagsService } from '../tags/tags.service.js';
import { readUploads, type UploadedFile } from '../../shared/uploads.js';
import { fromMarkdown } from '../../content/markdown-import.js';
import { toMarkdown } from '../../content/markdown-export.js';
import { importForm, moveBody, newPageForm, nudgeForm, pageSettingsForm } from './pages.schemas.js';
import type { PagesService } from './pages.service.js';

/** Markdown files: each at most 2 MB, at most 20 in one go. */
export const MARKDOWN_MAX_BYTES = 2 * 1024 * 1024;
const MARKDOWN_MAX_FILES = 20;

/** One uploaded file → a page's title, description and content. */
function readMarkdownFile(file: UploadedFile): {
  title: string;
  description: string;
  doc: DocNode;
} {
  const name = file.filename.split(/[\\/]/).pop() ?? '';
  if (!/\.(md|markdown|txt)$/i.test(name)) {
    throw badRequest('importMd.errors.notMarkdown', { params: { name } });
  }
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(file.data);
  } catch {
    throw badRequest('importMd.errors.notText', { params: { name } });
  }
  const page = fromMarkdown(source);
  // No title in the file: use its name, "linux-basics.md" → "linux basics".
  const fallback = name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .slice(0, 150);
  return { ...page, title: page.title ?? (fallback || 'Untitled') };
}

type AdminNode = TreeNode<PageSummary> & { state: string; children: AdminNode[] };

export function pagesRoutes(deps: {
  pages: PagesService;
  spaces: SpacesService;
  tags: TagsService;
  clock: Clock;
}): FastifyPluginAsync {
  const { pages, spaces } = deps;

  const withState = (nodes: TreeNode<PageSummary>[], now: number): AdminNode[] =>
    nodes.map((node) => ({
      ...node,
      state: pageState(node, now),
      children: withState(node.children, now),
    }));

  const renderTree = (
    reply: FastifyReply,
    spaceId: number,
    form: { values?: Record<string, string>; errors?: FieldErrors; importError?: string } = {},
    status?: number,
  ) => {
    const space = spaces.get(spaceId);
    const tree = withState(pages.tree(space.id), deps.clock());
    return reply.status(status ?? (form.errors ? 400 : 200)).view('admin/pages/tree.eta', {
      space,
      tree,
      // Choices for "Put it under", indented by depth.
      parents: flattenTree(tree).map((node) => ({
        id: node.id,
        title: node.title,
        depth: node.path.length - 1,
      })),
      values: form.values ?? {},
      errors: form.errors ?? {},
      importError: form.importError ?? '',
      importMaxMb: MARKDOWN_MAX_BYTES / (1024 * 1024),
    });
  };

  const renderPage = (
    reply: FastifyReply,
    page: Page,
    form: { values?: Record<string, string>; errors?: FieldErrors } = {},
  ) => {
    const space = spaces.get(page.spaceId);
    const tree = pages.tree(space.id);
    const node = flattenTree(tree).find((n) => n.id === page.id);
    return reply.status(form.errors ? 400 : 200).view('admin/pages/page.eta', {
      space,
      page,
      state: pageState(page, deps.clock()),
      publicPath: `/${[space.slug, ...(node?.path ?? [page.slug])].join('/')}`,
      preview: pages.renderDraft(page.id).html,
      values: form.values ?? {
        title: page.title,
        slug: page.slug,
        description: page.description,
        tags: deps.tags
          .forPage(page.id)
          .map((tag) => tag.name)
          .join(', '),
      },
      errors: form.errors ?? {},
    });
  };

  return async (app) => {
    app.get('/spaces/:id/pages', async (request, reply) =>
      renderTree(reply, idParam.parse(request.params).id),
    );

    app.post('/spaces/:id/pages', async (request, reply) => {
      const user = currentUser(request);
      const spaceId = idParam.parse(request.params).id;
      const parsed = newPageForm.safeParse(request.body);
      const t = reply.locals?.t;
      if (!parsed.success) {
        return renderTree(reply, spaceId, {
          values: keepValues(request.body),
          errors: t ? fieldErrors(parsed.error, t) : {},
        });
      }
      const id = pages.create(user, { spaceId, ...parsed.data });
      setFlash(reply, 'pages.created');
      // Straight into the editor: a new page is created in order to write it.
      return reply.redirect(`/admin/pages/${id}/edit`, 303);
    });

    app.get('/pages/:id', async (request, reply) =>
      renderPage(reply, pages.get(idParam.parse(request.params).id)),
    );

    app.post('/pages/:id', async (request, reply) => {
      const user = currentUser(request);
      const page = pages.get(idParam.parse(request.params).id);
      const t = reply.locals?.t;
      const values = keepValues(request.body);
      const parsed = pageSettingsForm.safeParse(request.body);
      if (!parsed.success) {
        return renderPage(reply, page, { values, errors: t ? fieldErrors(parsed.error, t) : {} });
      }
      const { tags: tagInput, ...meta } = parsed.data;
      try {
        pages.updateMeta(user, page.id, meta);
      } catch (error) {
        if (error instanceof AppError && error.messageKey === 'pages.errors.slugTaken' && t) {
          return renderPage(reply, page, { values, errors: { slug: t(error.messageKey) } });
        }
        throw error;
      }
      deps.tags.setForPage(user, page.id, tagInput);
      setFlash(reply, 'pages.saved');
      return reply.redirect(`/admin/pages/${page.id}`, 303);
    });

    app.post('/pages/:id/publish', async (request, reply) => {
      const { id } = idParam.parse(request.params);
      pages.publish(currentUser(request), id);
      setFlash(reply, 'pages.published');
      return reply.redirect(`/admin/pages/${id}`, 303);
    });

    app.post('/pages/:id/unpublish', async (request, reply) => {
      const { id } = idParam.parse(request.params);
      pages.unpublish(currentUser(request), id);
      setFlash(reply, 'pages.unpublished');
      return reply.redirect(`/admin/pages/${id}`, 303);
    });

    // The no-JavaScript way to rearrange the tree (and what keyboard shortcuts press).
    app.post('/pages/:id/nudge', async (request, reply) => {
      const page = pages.get(idParam.parse(request.params).id);
      pages.nudge(currentUser(request), page.id, nudgeForm.parse(request.body).direction);
      return reply.redirect(`/admin/spaces/${page.spaceId}/pages#page-${page.id}`, 303);
    });

    app.get('/pages/:id/delete', async (request, reply) => {
      const page = pages.get(idParam.parse(request.params).id);
      const node = flattenTree(pages.tree(page.spaceId)).find((n) => n.id === page.id);
      return reply.view('admin/pages/delete.eta', {
        page,
        childCount: node ? flattenTree(node.children).length : 0,
      });
    });

    app.post('/pages/:id/delete', async (request, reply) => {
      const page = pages.get(idParam.parse(request.params).id);
      pages.delete(currentUser(request), page.id);
      setFlash(reply, 'pages.deleted');
      return reply.redirect(`/admin/spaces/${page.spaceId}/pages`, 303);
    });

    // The saved draft as a Markdown file (what the editor shows, published or not).
    app.get('/pages/:id/export.md', async (request, reply) => {
      const page = pages.get(idParam.parse(request.params).id);
      return reply
        .type('text/markdown; charset=utf-8')
        .header('content-disposition', `attachment; filename="${page.slug}.md"`)
        .send(toMarkdown(page.draftJson, { title: page.title, description: page.description }));
    });

    // Markdown files become new draft pages, side by side under the chosen parent.
    app.post('/spaces/:id/import', { config: { multipartForm: true } }, async (request, reply) => {
      const user = currentUser(request);
      const spaceId = idParam.parse(request.params).id;
      const t = reply.locals?.t;
      try {
        const uploads = await readUploads(request, {
          maxBytes: MARKDOWN_MAX_BYTES,
          maxFiles: MARKDOWN_MAX_FILES,
        });
        const parentId = importForm.parse(uploads.fields).parentId;
        if (uploads.files.length === 0) throw badRequest('importMd.errors.noFile');
        const items = uploads.files.map((file) => readMarkdownFile(file));
        const ids = pages.importPages(user, { spaceId, parentId }, items);
        setFlash(reply, 'importMd.imported');
        return await reply.redirect(
          ids.length === 1
            ? `/admin/pages/${String(ids[0])}/edit`
            : `/admin/spaces/${spaceId}/pages`,
          303,
        );
      } catch (error) {
        if (!(error instanceof AppError) || !t || error.code === 'FORBIDDEN') throw error;
        // The upload limits speak of images; these are Markdown files.
        const key =
          error.messageKey === 'media.errors.tooLarge'
            ? 'importMd.errors.tooLarge'
            : error.messageKey === 'media.errors.tooMany'
              ? 'importMd.errors.tooMany'
              : error.messageKey;
        return renderTree(reply, spaceId, { importError: t(key, error.params) }, error.status);
      }
    });

    // JSON, for drag and drop.
    app.post('/api/pages/move', async (request) => {
      pages.move(currentUser(request), moveBody.parse(request.body));
      return { ok: true };
    });
  };
}
