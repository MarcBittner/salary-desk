import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';

const WEB_ROOT = fileURLToPath(new URL('../web', import.meta.url));

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV === 'production', trustProxy: (_address, hop) => hop < 1 });

  app.get('/health', async () => ({ status: 'ok' }));

  if (existsSync(`${WEB_ROOT}/index.html`)) {
    await app.register(fastifyStatic, { root: WEB_ROOT });
  }
  return app;
}
