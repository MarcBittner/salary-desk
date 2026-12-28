import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Session } from '../shared/types.ts';
import type { Context } from './context.ts';
import { AppError } from './errors.ts';

declare module 'fastify' {
  interface FastifyContextConfig {
    public?: boolean;
  }
}

const COOKIE = 'salary_desk_session';
const SESSION_SECONDS = 12 * 60 * 60;

const sha256 = (text: string) => createHash('sha256').update(text).digest();
const same = (a: string, b: string) => timingSafeEqual(sha256(a), sha256(b));
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Every route needs a session unless it is registered with `config: { public: true }`. */
export async function registerAuth(app: FastifyInstance, context: Context): Promise<void> {
  const { db, account } = context;
  await app.register(fastifyCookie);
  await app.register(fastifyRateLimit, { global: false });

  const tokenHash = (request: FastifyRequest) => sha256(request.cookies[COOKIE] ?? '').toString('hex');
  const hasSession = (request: FastifyRequest) =>
    db.get('SELECT 1 FROM sessions WHERE token_hash = :hash AND expires_at > :now', { hash: tokenHash(request), now: nowSeconds() }) !== undefined;
  const session: Session = { name: account.name, demo: context.demo };

  // Decided by the route the router matched, never by the address as typed: /%61pi/employees is /api/employees.
  app.addHook('onRequest', async (request) => {
    if (request.is404 || request.routeOptions.config.public || hasSession(request)) return;
    throw new AppError(401, 'SIGNED_OUT', 'Please sign in');
  });

  app.get('/api/sign-in-hint', { config: { public: true } }, async () =>
    context.demo ? { demo: { user: account.user, password: account.password } } : { demo: null },
  );

  app.get('/api/session', { config: { public: true } }, async (request) => ({ session: hasSession(request) ? session : null }));

  app.post('/api/session', { config: { public: true, rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { user, password } = z.object({ user: z.string().max(200), password: z.string().max(200) }).parse(request.body);
    const userMatches = same(user.trim().toLowerCase(), account.user.toLowerCase());
    if (!same(password, account.password) || !userMatches) {
      throw new AppError(401, 'WRONG_SIGN_IN', 'User or password is wrong');
    }
    const token = randomBytes(32).toString('base64url');
    db.run('DELETE FROM sessions WHERE expires_at <= :now', { now: nowSeconds() });
    db.run('INSERT INTO sessions VALUES (:hash, :expires)', { hash: sha256(token).toString('hex'), expires: nowSeconds() + SESSION_SECONDS });
    reply.setCookie(COOKIE, token, {
      path: '/', httpOnly: true, sameSite: 'lax', secure: request.protocol === 'https', maxAge: SESSION_SECONDS,
    });
    return { session };
  });

  app.delete('/api/session', { config: { public: true } }, async (request, reply) => {
    db.run('DELETE FROM sessions WHERE token_hash = :hash', { hash: tokenHash(request) });
    return reply.clearCookie(COOKIE, { path: '/' }).code(204).send();
  });
}
