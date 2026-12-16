import {
  createExpoMultipartUploadTransport,
  normalizeUploadUri,
} from '../../src/lib/upload-expo-transport';

jest.mock('expo-file-system/legacy', () => ({
  uploadAsync: jest.fn().mockResolvedValue({ status: 201, body: JSON.stringify({ id: 'att-1' }) }),
  FileSystemUploadType: { MULTIPART: 1, BINARY_CONTENT: 0 },
}));

const FileSystem = jest.requireMock('expo-file-system/legacy') as {
  uploadAsync: jest.Mock;
  FileSystemUploadType: { MULTIPART: number };
};

describe('upload-expo-transport', () => {
  it('normaliza URI sem esquema', () => {
    expect(normalizeUploadUri('/data/user/0/a.jpg')).toBe('file:///data/user/0/a.jpg');
    expect(normalizeUploadUri('file:///x')).toBe('file:///x');
  });

  it('envia multipart nativo com documentLabel', async () => {
    const transport = createExpoMultipartUploadTransport();
    await transport({
      url: 'https://api.test/clients/c1/attachments',
      token: 'tok',
      file: {
        id: 'f1',
        label: 'RG',
        name: 'foto.jpg',
        mime: 'image/jpeg',
        uri: 'file:///doc/foto.jpg',
      },
    });

    expect(FileSystem.uploadAsync).toHaveBeenCalledWith(
      'https://api.test/clients/c1/attachments',
      'file:///doc/foto.jpg',
      expect.objectContaining({
        fieldName: 'file',
        mimeType: 'image/jpeg',
        parameters: { documentLabel: 'RG' },
        headers: { Authorization: 'Bearer tok' },
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      }),
    );
  });
});