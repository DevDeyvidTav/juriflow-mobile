import { ApiError } from '../../src/lib/api-error';
import {
  assertFileReadable,
  parseUploadResponse,
  uploadLocalAttachment,
  type UploadTransport,
} from '../../src/lib/upload-attachment';
import type { LocalFile } from '../../src/lib/types';

jest.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: jest.fn().mockResolvedValue(Buffer.from('%PDF-test').toString('base64')),
  EncodingType: { Base64: 'base64' },
}));

function localFile(overrides: Partial<LocalFile> = {}): LocalFile {
  return {
    id: 'file-1',
    label: 'RG',
    name: 'rg.pdf',
    mime: 'application/pdf',
    uri: 'file:///data/cadastros/local-1/file-1-rg.pdf',
    ...overrides,
  };
}

describe('upload de anexos', () => {
  it('recusa arquivo inexistente ou vazio antes de enviar', async () => {
    await expect(
      assertFileReadable(async () => ({ exists: false }), localFile()),
    ).rejects.toThrow(/não encontrado/);

    await expect(
      assertFileReadable(async () => ({ exists: true, size: 0 }), localFile()),
    ).rejects.toThrow(/vazio/);
  });

  it('envia multipart com nome, mime e documentLabel na rota correta', async () => {
    const calls: { url: string; token: string; file: LocalFile }[] = [];
    const transport: UploadTransport = async (request) => {
      calls.push(request);
      return {
        status: 201,
        body: JSON.stringify({ id: 'att-99' }),
      };
    };

    const file = localFile();
    const result = await uploadLocalAttachment(
      'https://api.test',
      'token-abc',
      'client-remote',
      file,
      transport,
      async () => ({ exists: true, size: 42_000 }),
    );

    expect(result).toEqual({ id: 'att-99' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.test/clients/client-remote/attachments');
    expect(calls[0]?.token).toBe('token-abc');
    expect(calls[0]?.file).toEqual(file);
  });

  it('traduz 401, 413 e corpo de erro do servidor', () => {
    expect(() => parseUploadResponse(401, '{}')).toThrow(ApiError);
    expect(() => parseUploadResponse(401, '{}')).toThrow(/Sessão expirada/);
    expect(() => parseUploadResponse(413, '{}')).toThrow(/tamanho máximo/);
    expect(() => parseUploadResponse(400, JSON.stringify({ message: 'Arquivo obrigatório.' }))).toThrow(
      /Arquivo obrigatório/,
    );
  });

  it('monta multipart com part de arquivo, filename e documentLabel', async () => {
    const { createFetchMultipartTransport } = await import('../../src/lib/upload-attachment');
    const { canMaterializeUploadBlob } = await import('../../src/lib/upload-blob-capability');
    const appended: { key: string; value: unknown; filename?: string }[] = [];
    const transport = createFetchMultipartTransport(() => ({
      append(key: string, value: unknown, filename?: string) {
        appended.push({ key, value, filename });
      },
    }));

    const file = localFile();
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      text: async () => JSON.stringify({ id: 'ok' }),
    }) as typeof fetch;

    await transport({
      url: 'https://api.test/clients/x/attachments',
      token: 't',
      file,
    });

    const filePart = appended.find((row) => row.key === 'file');
    expect(filePart).toBeDefined();
    if (canMaterializeUploadBlob()) {
      expect(filePart?.value).toEqual(expect.any(Blob));
      expect(filePart?.filename).toBe('rg.pdf');
    } else {
      expect(filePart?.value).toEqual({
        uri: file.uri,
        name: 'rg.pdf',
        type: 'application/pdf',
      });
    }
    expect(appended).toEqual(
      expect.arrayContaining([{ key: 'documentLabel', value: 'RG', filename: undefined }]),
    );
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.test/clients/x/attachments',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer t' },
      }),
    );
  });
});