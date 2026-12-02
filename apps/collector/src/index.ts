import express, { type Request, type Response } from 'express';
import cors from 'cors';
import http from 'node:http';
import { appendFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { WebSocketServer } from 'ws';
import { broadcast, mountControlPlane } from './control.js';

export interface CollectorRecord {
  seq: number;
  ts: number;
  method: string;
  path: string;
  query: Record<string, any>;
  headers: Record<string, any>;
  rawBody: string;
}

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 4400;
const JSONL_PATH = resolve(process.cwd(), 'collector.jsonl');

export const records: CollectorRecord[] = [];
const MAX_RECORDS = 5000;
let lastSeq = 0;

/** Stores a record with a monotonically increasing seq so clients can ask for "records after N". */
function storeRecord(record: Omit<CollectorRecord, 'seq'>): CollectorRecord {
  const stored: CollectorRecord = { seq: ++lastSeq, ...record };
  records.push(stored);
  if (records.length > MAX_RECORDS) records.shift();
  try {
    appendFileSync(JSONL_PATH, JSON.stringify(stored) + '\n', 'utf-8');
  } catch {
    // ignore in tests
  }
  broadcast('record', {
    seq: stored.seq,
    ts: stored.ts,
    method: stored.method,
    path: stored.path,
    bytes: stored.rawBody.length,
  });
  return stored;
}

// Ensure collector.jsonl exists
if (!existsSync(JSONL_PATH)) {
  writeFileSync(JSONL_PATH, '', 'utf-8');
}

export function attachWebSocketServer(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (socket, req) => {
    socket.on('message', (message) => {
      const rawBody = typeof message === 'string' ? message : message.toString('utf-8');
      storeRecord({
        ts: Date.now(),
        method: 'WS',
        path: req.url || '/ws',
        query: {},
        headers: req.headers as Record<string, any>,
        rawBody,
      });

      socket.send('ack');
    });
  });

  return wss;
}

export function createCollectorApp(): express.Express {
  const app = express();

  app.use(cors({ origin: '*', credentials: false }));

  // Raw body parser for any content-type
  app.use(
    express.raw({
      type: () => true,
      limit: '50mb',
    }),
  );

  // Health endpoint
  app.get('/__health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok', port: PORT, count: records.length, lastSeq });
  });

  // Query records endpoint (?after=<seq> returns only newer records)
  app.get('/__records', (req: Request, res: Response) => {
    const after = Number(req.query.after);
    res.status(200).json(Number.isFinite(after) ? records.filter((r) => r.seq > after) : [...records]);
  });

  // Metadata only (no bodies, headers or query values) for dashboards
  app.get('/__records/meta', (_req: Request, res: Response) => {
    res.status(200).json(
      records.slice(-1000).map((r) => ({
        seq: r.seq,
        ts: r.ts,
        method: r.method,
        path: r.path,
        bytes: r.rawBody.length,
      })),
    );
  });

  app.get('/__record/:seq', (req: Request, res: Response) => {
    const record = records.find((r) => r.seq === Number(req.params.seq));
    if (!record) return void res.status(404).json({ error: 'record not found' });
    res.status(200).json(record);
  });

  // Reset records endpoint
  app.post('/__reset', (_req: Request, res: Response) => {
    records.length = 0;
    try {
      writeFileSync(JSONL_PATH, '', 'utf-8');
    } catch {
      // ignore
    }
    broadcast('records-reset', { lastSeq });
    res.status(200).json({ status: 'reset', count: 0 });
  });

  // 1x1 transparent gif buffer for image GET requests
  const transparentGif = Buffer.from(
    'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    'base64',
  );

  mountControlPlane(app);

  // Catch-all route to record everything
  app.all('*', (req: Request, res: Response) => {
    let rawBody = '';
    if (Buffer.isBuffer(req.body)) {
      rawBody = req.body.toString('utf-8');
    } else if (typeof req.body === 'string') {
      rawBody = req.body;
    }

    storeRecord({
      ts: Date.now(),
      method: req.method,
      path: req.path,
      query: req.query as Record<string, any>,
      headers: req.headers as Record<string, any>,
      rawBody,
    });

    // If request looks like an image, return 1x1 GIF
    if (
      req.path.endsWith('.gif') ||
      req.path.endsWith('.png') ||
      req.headers.accept?.includes('image/')
    ) {
      res.setHeader('Content-Type', 'image/gif');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.status(200).send(transparentGif);
      return;
    }

    res.status(200).json({ status: 'ok', recorded: true });
  });

  return app;
}

// Start server if executed directly
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`) {
  const app = createCollectorApp();
  const server = http.createServer(app);
  attachWebSocketServer(server);
  // Loopback only: the collector stores raw demo payloads and can start benchmark runs.
  const HOST = process.env.HOST ?? '127.0.0.1';
  server.listen(PORT, HOST, () => {
    console.log(`[ShadowGate Collector] Listening on http://${HOST}:${PORT}`);
  });
}
