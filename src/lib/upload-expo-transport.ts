import * as FileSystem from 'expo-file-system/legacy';
import { FileSystemUploadType } from 'expo-file-system/legacy';
import { createFetchMultipartTransport, type UploadTransport } from './upload-attachment';
import { usesNativeMultipartFile } from './upload-platform';

/** Garante esquema aceito pelo uploader nativo (arquivos em documentDirectory). */
export function normalizeUploadUri(uri: string): string {
  const trimmed = uri.trim();
  if (trimmed.startsWith('file://') || trimmed.startsWith('content://')) return trimmed;
  return `file://${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

/** Multipart via módulo nativo — evita Unsupported FormDataPart do fetch no Hermes. */
export function createExpoMultipartUploadTransport(): UploadTransport {
  return async ({ url, token, file }) => {
    const mime = file.mime || 'application/octet-stream';
    const parameters: Record<string, string> = {};
    if (file.label?.trim()) parameters.documentLabel = file.label.trim();

    const result = await FileSystem.uploadAsync(url, normalizeUploadUri(file.uri), {
      httpMethod: 'POST',
      uploadType: FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: mime,
      parameters,
      headers: { Authorization: `Bearer ${token}` },
    });
    return { status: result.status, body: result.body };
  };
}

export function pickUploadTransport(): UploadTransport {
  if (usesNativeMultipartFile()) return createExpoMultipartUploadTransport();
  return createFetchMultipartTransport();
}