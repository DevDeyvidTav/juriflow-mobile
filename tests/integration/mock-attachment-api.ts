import express from 'express';
import multer from 'multer';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Server } from 'http';

export type MockApi = {
  baseUrl: string;
  server: Server;
  app: express.Express;
  uploads: { clientId: string; fileName: string; label?: string; size: number }[];
  clients: Set<string>;
};

export function startMockAttachmentApi(port = 0): Promise<MockApi> {
  const uploads: MockApi['uploads'] = [];
  const clients = new Set<string>();
  const uploadDir = mkdtempSync(join(tmpdir(), 'mobile-mock-uploads-'));
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, file.originalname.replace(/[^\w.\-]/g, '_')),
  });
  const upload = multer({ storage, limits: { fileSize: 100 * 1024 * 1024 } });

  const app = express();
  app.use(express.json());

  app.post('/auth/login', (_req, res) => {
    res.json({
      access_token: 'test-token',
      user: { id: 'u1', name: 'Teste', email: 't@t.com', role: 'EXTERNAL', screenPermissions: ['cadastro'] },
    });
  });

  app.get('/kanban-boards', (_req, res) => {
    res.json([{ id: 'k1', name: 'Principal', slug: 'principal', requiredFields: ['name', 'cpf'] }]);
  });

  app.post('/clients', (req, res) => {
    if (!req.body?.clientRequestId) {
      res.status(400).json({ message: 'clientRequestId obrigatório no mock.' });
      return;
    }
    const id = `remote-${req.body.clientRequestId}`;
    clients.add(id);
    res.status(201).json({ id });
  });

  app.post('/clients/:id/attachments', upload.single('file'), (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ message: 'Arquivo obrigatório.' });
      return;
    }
    uploads.push({
      clientId: req.params.id,
      fileName: file.originalname,
      label: typeof req.body.documentLabel === 'string' ? req.body.documentLabel : undefined,
      size: file.size,
    });
    res.status(201).json({ id: `att-${uploads.length}` });
  });

  app.post('/triagem/clients/:id/comments', (_req, res) => {
    res.json({ id: 'comment-1' });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const message = err instanceof Error ? err.message : 'erro no mock';
      res.status(400).json({ message });
    },
  );

  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Falha ao abrir porta do mock'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        server,
        app,
        uploads,
        clients,
      });
    });
  });
}

export function writeFixturePdf(): { uri: string; name: string } {
  const dir = mkdtempSync(join(tmpdir(), 'mobile-fixture-'));
  const name = 'rg-mobile.pdf';
  const path = join(dir, name);
  writeFileSync(path, '%PDF-1.4 fixture mobile expo\n%%EOF\n');
  const uri = `file:///${path.replace(/\\/g, '/')}`;
  return { uri, name, path };
}

export function uploadedBytes(mock: MockApi, index = 0): number {
  return mock.uploads[index]?.size ?? 0;
}

export function diskHasFile(mock: MockApi, index = 0): boolean {
  const name = mock.uploads[index]?.fileName;
  if (!name) return false;
  return readFileSync(join((mock as unknown as { uploadDir?: string }).uploadDir ?? '', name)).length > 0;
}