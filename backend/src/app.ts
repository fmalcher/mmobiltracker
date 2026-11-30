import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { LIMITS } from '@mmobiltracker/shared';
import type { RevisionStore } from './revision-store.ts';
import { registerRoutes } from './routes.ts';

export interface AppOptions {
  store: RevisionStore;
  /** Directory of the built Angular app. Optional during development. */
  webRoot?: string;
  logger?: boolean;
}

export function createApp({ store, webRoot, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger, bodyLimit: LIMITS.bodyBytes });
  registerRoutes(app, store);

  const hasWeb = webRoot !== undefined && existsSync(webRoot);
  if (hasWeb) {
    app.register(fastifyStatic, {
      root: webRoot,
      cacheControl: false,
      setHeaders: (response, path) => {
        // Only files with a content hash may be cached. A stale index.html or ngsw.json
        // would keep the phone on an old version.
        const hashed = /[/\\](main|chunk|styles|polyfills)-[\w-]{8}\.(js|css)$/.test(path);
        response.header('cache-control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !request.url.startsWith('/api/') && !/\.\w+($|\?)/.test(request.url);
    if (hasWeb && isPage) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'not found' });
  });
  return app;
}
