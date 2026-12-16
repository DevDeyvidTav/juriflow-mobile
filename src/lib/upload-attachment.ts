import * as FileSystem from 'expo-file-system/legacy';
import { ApiError } from './api-error';
import { canMaterializeUploadBlob } from './upload-blob-capability';
import { usesNativeMultipartFile } from './upload-platform';
import { SESSION_EXPIRED_MESSAGE } from './session-messages';
import type { LocalFile } from './types';

export { canMaterializeUploadBlob } from './upload-blob-capability';

export type UploadTransport = (request: {
  url: string;
  token: string;
  file: LocalFile;
}) => Promise<{ status: number; body: string }>;

export type FileReadable = (uri: string) => Promise<{ exists: boolean; size?: number }>;

export async function assertFileReadable(read: FileReadable, file: LocalFile): Promise<void> {
  const info = await read(file.uri);
  if (!info.exists) {
    throw new ApiError(`Arquivo não encontrado no aparelho: ${file.name}`, 0);
  }
  if (info.size !== undefined && info.size <= 0) {
    throw new ApiError(`Arquivo parece vazio: ${file.name}`, 400);
  }
}

export function parseUploadResponse(status: number, body: string): { id: string } {
  if (status === 401) throw new ApiError(SESSION_EXPIRED_MESSAGE, 401);
  if (status === 413) throw new ApiError('Arquivo excede o tamanho máximo permitido.', 413);
  if (status < 200 || status >= 300) {
    let parsed: { message?: string | string[] } = {};
    try {
      parsed = JSON.parse(body || '{}') as { message?: string | string[] };
    } catch {
      parsed = {};
    }
    const raw = Array.isArray(parsed.message) ? parsed.message.join(', ') : parsed.message;
    throw new ApiError(raw || `Falha no envio (erro ${status}).`, status);
  }
  return JSON.parse(body) as { id: string };
}

export async function uploadLocalAttachment(
  apiUrl: string,
  token: string,
  clientId: string,
  file: LocalFile,
  transport: UploadTransport,
  read: FileReadable,
): Promise<{ id: string }> {
  await assertFileReadable(read, file);
  const url = `${apiUrl.replace(/\/$/, '')}/clients/${clientId}/attachments`;
  const result = await transport({ url, token, file });
  return parseUploadResponse(result.status, result.body);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return Uint8Array.from(Buffer.from(base64, 'base64'));
}

/** Lê o arquivo da pasta privada do app antes do multipart (evita envio vazio). */
export async function readFileBytes(uri: string): Promise<Uint8Array> {
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return base64ToBytes(base64);
}

type FormDataLike = {
  append(name: string, value: unknown, filename?: string): void;
};

type ReactNativeFormFile = {
  uri: string;
  name: string;
  type: string;
};

function nativeFormFile(mime: string, file: LocalFile): ReactNativeFormFile {
  return { uri: file.uri, name: file.name, type: mime };
}

function uploadFilePart(mime: string, file: LocalFile, bytes: Uint8Array): Blob | File | ReactNativeFormFile {
  if (usesNativeMultipartFile()) {
    return nativeFormFile(mime, file);
  }
  if (!canMaterializeUploadBlob()) {
    return { uri: file.uri, name: file.name, type: mime };
  }
  if (typeof File !== 'undefined') {
    return new File([bytes], file.name, { type: mime });
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Multipart via fetch: Blob onde o runtime suporta; senão `{ uri, name, type }` (padrão RN).
 * Arquivos ficam na pasta privada (`documentDirectory`) com nome no campo `name`.
 */
export function createFetchMultipartTransport(formDataFactory: () => FormDataLike = () => new FormData()): UploadTransport {
  return async ({ url, token, file }) => {
    const mime = file.mime || 'application/octet-stream';
    const body = formDataFactory();
    if (usesNativeMultipartFile()) {
      body.append('file', nativeFormFile(mime, file));
    } else {
      const bytes = await readFileBytes(file.uri);
      const part = uploadFilePart(mime, file, bytes);
      if (part instanceof Blob) {
        body.append('file', part, file.name);
      } else {
        body.append('file', part as ReactNativeFormFile);
      }
    }
    if (file.label?.trim()) {
      body.append('documentLabel', file.label.trim());
    }
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: body as BodyInit,
    });
    return { status: response.status, body: await response.text() };
  };
}