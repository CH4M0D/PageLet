/**
 * The Import and export screen (owners and admins): download the whole site
 * as a .zip, or import one into an empty site.
 */
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { AppError, forbidden } from '../../shared/errors.js';
import { saveUpload } from '../../shared/uploads.js';
import type { Actor } from '../../shared/types.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import type { SiteExporter } from './site-export.js';
import { IMPORT_MAX_BYTES, type ImportSummary, type SiteImporter } from './site-import.js';

/** Imports are big and rare, but someone fixing a file may try a few times. */
const IMPORT_RATE = { max: 20, timeWindow: '10 minutes' };

export function portabilityRoutes(deps: {
  siteExporter: SiteExporter;
  siteImporter: SiteImporter;
  dataDir: string;
}): FastifyPluginAsync {
  const manager = (request: FastifyRequest): Actor => {
    const user = currentUser(request);
    if (!can(user.role, 'site.transfer')) throw forbidden();
    return user;
  };

  const render = (
    reply: FastifyReply,
    result: { error?: string | undefined; imported?: ImportSummary } = {},
  ): FastifyReply =>
    reply.status(result.error ? 400 : 200).view('admin/import-export.eta', {
      canImport: deps.siteImporter.canImport(),
      maxGb: IMPORT_MAX_BYTES / (1024 * 1024 * 1024),
      error: result.error ?? '',
      imported: result.imported ?? null,
    });

  return async (app) => {
    app.get('/import-export', async (request, reply) => {
      manager(request);
      return render(reply);
    });

    app.get('/export.zip', async (request, reply) => {
      const { filename, stream } = deps.siteExporter.export(manager(request));
      return reply
        .header('content-type', 'application/zip')
        .header('content-disposition', `attachment; filename="${filename}"`)
        .header('cache-control', 'no-store')
        .send(stream);
    });

    app.post(
      '/import',
      { config: { multipartForm: true, rateLimit: IMPORT_RATE } },
      async (request, reply) => {
        const actor = manager(request);
        const t = reply.locals?.t;
        const temp = path.join(deps.dataDir, `.import-${randomBytes(8).toString('hex')}.zip`);
        try {
          const upload = await saveUpload(request, { maxBytes: IMPORT_MAX_BYTES }, temp);
          if (!upload) return await render(reply, { error: t?.('portability.errors.noFile') });
          const imported = await deps.siteImporter.importZip(actor, temp);
          request.log.warn({ by: actor.id, ...imported }, 'site imported');
          return await render(reply, { imported });
        } catch (error) {
          if (!(error instanceof AppError) || error.code === 'FORBIDDEN') throw error;
          if (error.cause) request.log.warn({ err: error.cause }, 'import refused');
          return await render(reply, { error: t?.(error.messageKey, error.params) });
        } finally {
          await rm(temp, { force: true });
        }
      },
    );
  };
}
