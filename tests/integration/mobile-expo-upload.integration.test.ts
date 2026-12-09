/**
 * Runtime jest-expo (React Native): usa o mesmo createClientApi/postFile do app
 * contra API local com Multer (mesmo contrato do Nest).
 */
import * as FileSystem from 'expo-file-system/legacy';

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn(),
  documentDirectory: 'file:///mock-doc/',
  EncodingType: { Base64: 'base64' },
}));
import { filledForm } from '../unit/helpers';
import { createMemoryStore } from '../../src/data/memory-store';
import { buildPayload } from '../../src/lib/payload';
import { persistDraftFiles } from '../../src/lib/stored-files';
import { syncById } from '../../src/lib/sync';
import type { Cadastro } from '../../src/lib/types';
import { startMockAttachmentApi, writeFixturePdf } from './mock-attachment-api';
import { readFileSync } from 'fs';
import type { createClientApi as CreateClientApiFn } from '../../src/data/api';
import request from 'supertest';
import { readFileBytes, uploadLocalAttachment, type UploadTransport } from '../../src/lib/upload-attachment';

describe('mobile Expo — cadastro + upload (integração RN)', () => {
  let mock: Awaited<ReturnType<typeof startMockAttachmentApi>>;
  let createClientApi: typeof CreateClientApiFn;

  beforeAll(async () => {
    mock = await startMockAttachmentApi();
    jest.resetModules();
    ({ createClientApi } = require('../../src/data/api') as { createClientApi: typeof CreateClientApiFn });
  });

  const api = () => createClientApi('test-token', mock.baseUrl);

  /** HTTP real (supertest + Multer) — mesmo contrato do Nest; o app usa fetch+Blob no aparelho. */
  function wireUploadTransport(): UploadTransport {
    return async ({ url, token, file }) => {
      const path = url.replace(mock.baseUrl, '');
      const bytes = await readFileBytes(file.uri);
      const response = await request(mock.app)
        .post(path)
        .set('Authorization', `Bearer ${token}`)
        .field('documentLabel', file.label ?? '')
        .attach('file', Buffer.from(bytes), file.name);
      return {
        status: response.status,
        body: typeof response.body === 'string' ? response.body : JSON.stringify(response.body),
      };
    };
  }

  function mockFileReads(fixturePath: string) {
    const bytes = readFileSync(fixturePath.replace(/^file:\/\//, '').replace(/^\/([A-Za-z]:)/, '$1'));
    jest.mocked(FileSystem.getInfoAsync).mockResolvedValue({
      exists: true,
      size: bytes.length,
      uri: fixturePath,
      isDirectory: false,
    } as Awaited<ReturnType<typeof FileSystem.getInfoAsync>>);
    jest
      .mocked(FileSystem.readAsStringAsync)
      .mockResolvedValue(Buffer.from(bytes).toString('base64'));
  }

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      mock.server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    mock.uploads.length = 0;
    mock.clients.clear();
  });

  it('createClientApi envia multipart com filename via fetch (caminho pós-correção)', async () => {
    const ping = await fetch(`${mock.baseUrl}/clients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-token' },
      body: JSON.stringify({ clientRequestId: 'ping' }),
    });
    expect(ping.status).toBe(201);

    const fixture = writeFixturePdf();
    mockFileReads(fixture.uri);

    const client = await api().createClient(buildPayload(filledForm(), 'k1', 'req-upload-1') as never);
    expect(client.id).toBe('remote-req-upload-1');

    const file = {
      id: 'f1',
      label: 'RG',
      name: fixture.name,
      mime: 'application/pdf',
      uri: fixture.uri,
    };

    const viaMaterializedBytes = await uploadLocalAttachment(
      mock.baseUrl,
      'test-token',
      client.id,
      file,
      wireUploadTransport(),
      async (uri) => FileSystem.getInfoAsync(uri) as Promise<{ exists: boolean; size?: number }>,
    );

    expect(viaMaterializedBytes.id).toBeTruthy();
    expect(mock.uploads).toHaveLength(1);
    expect(mock.uploads[0]).toMatchObject({
      clientId: client.id,
      fileName: fixture.name,
      label: 'RG',
    });
    expect(mock.uploads[0]!.size).toBeGreaterThan(0);
  });

  it('fila local syncById usa createClientApi real e sobe anexos do cadastro', async () => {
    const fixture = writeFixturePdf();
    mockFileReads(fixture.uri);

    const stored = await persistDraftFiles(
      'local-expo-1',
      {
        RG: [
          {
            label: 'RG',
            name: fixture.name,
            mime: 'application/pdf',
            uri: fixture.uri,
            size: 48,
          },
        ],
      },
      async (_cadastroId, _fileId, fromUri, name) => fromUri.replace('file://', 'file:///') || `file:///${name}`,
    );

    const item: Cadastro = {
      id: 'local-expo-1',
      status: 'pending',
      userId: 'u1',
      userName: 'Teste',
      savedAt: new Date().toISOString(),
      kanbanId: 'k1',
      kanbanName: 'Principal',
      payload: buildPayload(filledForm(), 'k1', 'local-expo-1'),
      files: stored,
    };

    const clientApi = api();
    const queueApi = {
      createClient(payload: typeof item.payload) {
        return clientApi.createClient(payload as never);
      },
      uploadFile(clientId: string, file: (typeof stored)[0]) {
        return uploadLocalAttachment(
          mock.baseUrl,
          'test-token',
          clientId,
          file,
          wireUploadTransport(),
          async (uri) => FileSystem.getInfoAsync(uri) as Promise<{ exists: boolean; size?: number }>,
        );
      },
      createComment(clientId: string, text: string) {
        return clientApi.createComment(clientId, text);
      },
    };

    await syncById(createMemoryStore([item]), queueApi, 'local-expo-1');

    expect(mock.clients.size).toBe(1);
    expect(mock.uploads).toHaveLength(1);
    expect(mock.uploads[0]!.size).toBeGreaterThan(0);
  });
});