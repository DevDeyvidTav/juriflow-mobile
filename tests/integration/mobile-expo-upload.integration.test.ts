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
import { createClientApi } from '../../src/data/api';
import request from 'supertest';
import * as blobCapability from '../../src/lib/upload-blob-capability';
import * as uploadAttachment from '../../src/lib/upload-attachment';
import {
  createFetchMultipartTransport,
  uploadLocalAttachment,
  type UploadTransport,
} from '../../src/lib/upload-attachment';

describe('mobile Expo — cadastro + upload (integração RN)', () => {
  let mock: Awaited<ReturnType<typeof startMockAttachmentApi>>;

  beforeAll(async () => {
    mock = await startMockAttachmentApi();
  });

  const api = () => createClientApi('test-token', mock.baseUrl);

  /** jest-expo + undici não reproduzem o multipart nativo `{ uri }` do RN; valida bytes + Multer. */
  function multerUploadTransport(): UploadTransport {
    return async ({ url, token, file }) => {
      const path = url.replace(mock.baseUrl, '');
      const bytes = await uploadAttachment.readFileBytes(file.uri);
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

  let transportSpy: jest.SpiedFunction<typeof uploadAttachment.createFetchMultipartTransport>;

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
    transportSpy = jest
      .spyOn(uploadAttachment, 'createFetchMultipartTransport')
      .mockImplementation(() => multerUploadTransport());
  });

  afterEach(() => {
    transportSpy.mockRestore();
  });

  it('readFileBytes + postFile (via createClientApi) entregam PDF ao Multer', async () => {
    const fixture = writeFixturePdf();
    mockFileReads(fixture.uri);

    const client = await api().createClient(buildPayload(filledForm(), 'k1', 'req-fetch-transport') as never);
    const file = {
      id: 'f1',
      label: 'RG',
      name: fixture.name,
      mime: 'application/pdf',
      uri: fixture.uri,
    };

    const result = await uploadLocalAttachment(
      mock.baseUrl,
      'test-token',
      client.id,
      file,
      multerUploadTransport(),
      async (uri) => FileSystem.getInfoAsync(uri) as Promise<{ exists: boolean; size?: number }>,
    );

    expect(result.id).toBeTruthy();
    expect(mock.uploads).toHaveLength(1);
    expect(mock.uploads[0]).toMatchObject({
      clientId: client.id,
      fileName: fixture.name,
      label: 'RG',
    });
    expect(mock.uploads[0]!.size).toBeGreaterThan(0);
  });

  it('no perfil Hermes (sem Blob) anexa { uri, name, type } no FormData', () => {
    transportSpy.mockRestore();
    const spy = jest.spyOn(blobCapability, 'canMaterializeUploadBlob').mockReturnValue(false);
    const appended: unknown[] = [];
    const transport = createFetchMultipartTransport(() => ({
      append(_key: string, value: unknown) {
        appended.push(value);
      },
    }));

    const fixture = writeFixturePdf();
    mockFileReads(fixture.uri);

    return transport({
      url: `${mock.baseUrl}/clients/x/attachments`,
      token: 't',
      file: { id: 'f', label: 'RG', name: fixture.name, mime: 'application/pdf', uri: fixture.uri },
    }).then(() => {
      expect(appended[0]).toEqual({
        uri: fixture.uri,
        name: fixture.name,
        type: 'application/pdf',
      });
    }).finally(() => spy.mockRestore());
  });

  it('createClientApi.uploadFile usa createFetchMultipartTransport de ponta a ponta', async () => {
    const fixture = writeFixturePdf();
    mockFileReads(fixture.uri);

    const client = await api().createClient(buildPayload(filledForm(), 'k1', 'req-upload-1') as never);
    expect(client.id).toBe('remote-req-upload-1');

    const uploaded = await api().uploadFile(client.id, {
      id: 'f1',
      label: 'RG',
      name: fixture.name,
      mime: 'application/pdf',
      uri: fixture.uri,
    });

    expect(uploaded.id).toBeTruthy();
    expect(mock.uploads).toHaveLength(1);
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
        return clientApi.uploadFile(clientId, file);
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