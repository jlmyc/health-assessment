import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
const db = new PGlite(process.env.PGLITE_DIR || undefined);
await db.waitReady;
const port = Number(process.env.PGLITE_PORT || 5433);
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 20 });
await server.start();
console.log('PGlite listening on 127.0.0.1:' + port);
process.on('SIGTERM', async () => { await server.stop(); await db.close(); process.exit(0); });
