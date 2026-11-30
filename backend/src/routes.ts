import type { FastifyInstance } from 'fastify';
import {
  API, difference, digestIds, isReconcileRequest,
  type DigestResponse, type PushResponse, type ReconcileResponse,
} from '@mmobiltracker/shared';
import type { RevisionStore } from './revision-store.ts';

export function registerRoutes(app: FastifyInstance, store: RevisionStore): void {
  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  app.get(API.health, async () => {
    store.ids();
    return { status: 'ok' };
  });

  app.post(API.push, async (request, reply): Promise<PushResponse> => {
    const revisions = (request.body as { revisions?: unknown } | null)?.revisions;
    if (!Array.isArray(revisions)) return reply.code(400).send({ error: 'revisions missing' });
    return store.add(revisions);
  });

  app.get(API.digest, async (): Promise<DigestResponse> => ({ digest: await digestIds(store.ids()) }));

  app.post(API.reconcile, async (request, reply): Promise<ReconcileResponse> => {
    if (!isReconcileRequest(request.body)) return reply.code(400).send({ error: 'ids missing' });
    const own = store.ids();
    return {
      revisions: store.get(difference(own, request.body.ids)),
      missing: difference(request.body.ids, own),
    };
  });
}
