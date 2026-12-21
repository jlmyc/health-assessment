import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

/**
 * 本地开发 / 测试用的 PostgreSQL 协议服务（PGlite 的 WASM Postgres 内核）。
 * 不需要 Docker、不需要管理员权限，监听 127.0.0.1:5433，提供与 PostgreSQL 相同的 wire protocol，
 * Prisma 直接通过 DATABASE_URL 连接即可。
 *
 * 数据目录：process.env.PGLITE_DIR，默认 .pglite-data（内存模式下可用 :memory:）
 */
const dataDir = process.env.PGLITE_DIR || '.pglite-data';
const port = Number(process.env.PGLITE_PORT || 5433);

const db = new PGlite(dataDir === ':memory:' ? undefined : dataDir);
await db.waitReady;

const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 50 });
await server.start();
console.log(`PGlite listening on 127.0.0.1:${port} (dataDir=${dataDir})`);

const shutdown = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
