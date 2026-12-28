import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type RouteOptions } from 'fastify';
import { ZodError } from 'zod';
import { registerAuth } from './auth.ts';
import type { Context } from './context.ts';
import { AppError } from './errors.ts';
import { registerRoutes } from './routes.ts';
import { resetDemo } from './seed.ts';

const WEB_ROOT = fileURLToPath(new URL('../web', import.meta.url));

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
};

export async function buildApp(context: Context, onRoute?: (route: RouteOptions) => void): Promise<FastifyInstance> {
  const isEmpty = !context.db.get('SELECT 1 FROM employees');
  if (context.demo && isEmpty) resetDemo(context);

  const app = Fastify({
    logger: process.env.NODE_ENV === 'production' ? { level: process.env.LOG_LEVEL ?? 'warn' } : false,
    // One proxy stands in front; only what that one says about the client is believed.
    trustProxy: (_address, hop) => hop < 1,
  });

  if (onRoute) app.addHook('onRoute', onRoute);
  app.addHook('onSend', async (request, reply) => {
    reply.headers(SECURITY_HEADERS);
    if (!request.is404 && !request.routeOptions.config.public) reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.status).send({ code: error.code, message: error.message });
    }
    if (error instanceof ZodError) {
      const message = [...new Set(error.issues.map((issue) => issue.message))].join('. ');
      return reply.code(422).send({ code: 'INVALID', message });
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status === 413) return reply.code(413).send({ code: 'TOO_LARGE', message: 'The file is larger than 8 MB' });
    if (status === 429) return reply.code(429).send({ code: 'SLOW_DOWN', message: 'Too many attempts. Wait a minute' });
    if (status >= 400 && status < 500) {
      return reply.code(status).send({ code: 'BAD_REQUEST', message: (error as Error).message });
    }
    request.log.error(error);
    return reply.code(500).send({ code: 'INTERNAL', message: 'Something went wrong on our side. Nothing was changed' });
  });

  app.get('/health', { config: { public: true } }, async () => {
    context.db.get('SELECT 1');
    return { status: 'ok' };
  });
  await registerAuth(app, context);
  await registerRoutes(app, context);

  const hasWebBuild = existsSync(`${WEB_ROOT}/index.html`);
  if (hasWebBuild) {
    // Routes added from here on are the files of the built page.
    app.addHook('onRoute', (route) => {
      route.config = { ...route.config, public: true };
    });
    await app.register(fastifyStatic, {
      root: WEB_ROOT,
      setHeaders: (reply, path) =>
        reply.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'),
    });
  }
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !request.url.startsWith('/api') && !request.url.startsWith('/assets/');
    if (isPage && hasWebBuild) return reply.header('cache-control', 'no-cache').sendFile('index.html');
    return reply.code(404).send({ code: 'NOT_FOUND', message: 'There is nothing at this address' });
  });
  return app;
}
