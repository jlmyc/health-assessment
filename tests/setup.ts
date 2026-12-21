import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterAll, beforeEach } from 'vitest';

/**
 * 测试环境：
 * - 进程内启动一个真实 PostgreSQL 内核（PGlite WASM），通过 TCP 暴露 PostgreSQL 协议
 * - Prisma Client 连接这个本地服务，测试跑的是真实 SQL、真实事务、真实唯一约束
 * - 每个测试前清空表，保证用例互相独立
 *
 * 注意：这里用顶层 await，确保 DATABASE_URL 在测试文件 import '@/lib/db' 之前就已设置。
 */

let prismaClient: typeof import('@/lib/db').prisma;

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

const db = new PGlite();
await db.waitReady;
const migrationSql = fs.readFileSync(
  path.resolve(__dirname, '../prisma/migrations/0001_init/migration.sql'),
  'utf8',
);
await db.exec(migrationSql);

const port = await getFreePort();
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 1 });
await server.start();
// PGlite 的 TCP 协议桥一次只安全地服务一个会话；并发逻辑测试靠单连接上的
// 异步交错 + 乐观锁重试来验证，生产环境使用真实 PostgreSQL 时可放开连接池。
process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${port}/postgres?schema=public&connection_limit=1`;

const mod = await import('@/lib/db');
prismaClient = mod.prisma;

beforeEach(async () => {
  await prismaClient.$executeRawUnsafe(
    'TRUNCATE TABLE "Assessment", "Subscription", "User" CASCADE',
  );
});

afterAll(async () => {
  await prismaClient?.$disconnect();
  await server?.stop();
  await db?.close();
});
