import * as FileSystem from 'expo-file-system/legacy';
import { ApiError } from '../lib/api-error';
import { withRetry } from '../lib/retry';
import { emitUnauthorized } from '../lib/session-events';
import type { BenefitType, ClientApi, CloudClient, KanbanBoard, LocalFile, Session } from '../lib/types';
import { readUpdate, type AppUpdate } from '../lib/version';

export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3001';
export const VERSION_URL = process.env.EXPO_PUBLIC_VERSION_URL || '';

export const SESSION_EXPIRED_MESSAGE = 'Sessão expirada. Entre novamente no aplicativo.';

function unauthorizedError(): ApiError {
  emitUnauthorized();
  return new ApiError(SESSION_EXPIRED_MESSAGE, 401);
}

async function errorFrom(response: Response): Promise<ApiError> {
  if (response.status === 413) {
    return new ApiError('Arquivo excede o tamanho máximo permitido.', 413);
  }
  const body = await response.json().catch(() => ({ message: 'Erro na requisição' }));
  const raw = Array.isArray(body.message) ? body.message.join(', ') : body.message;
  return new ApiError(raw || 'Erro na requisição', response.status);
}

async function request<T>(path: string, token: string | null, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}${path}`, { ...options, headers });
  if (response.status === 401 && token) throw unauthorizedError();
  if (!response.ok) throw await errorFrom(response);
  return response.json() as Promise<T>;
}

export async function login(email: string, password: string): Promise<Session> {
  const data = await request<{
    access_token: string;
    user: Session['user'];
  }>('/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  return {
    token: data.access_token,
    user: {
      ...data.user,
      screenPermissions: data.user.screenPermissions ?? [],
    },
  };
}

export type CatalogFetch = {
  kanbans: KanbanBoard[] | null;
  benefits: BenefitType[] | null;
};

function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

export async function fetchCatalog(token: string): Promise<CatalogFetch> {
  const [kanbans, benefits] = await Promise.allSettled([
    request<KanbanBoard[]>('/kanban-boards', token),
    request<BenefitType[]>('/benefits', token),
  ]);
  return {
    kanbans: kanbans.status === 'fulfilled' ? asList<KanbanBoard>(kanbans.value) : null,
    benefits: benefits.status === 'fulfilled' ? asList<BenefitType>(benefits.value) : null,
  };
}

export async function fetchHistory(token: string): Promise<CloudClient[]> {
  const data = await request<CloudClient[]>('/clients?scope=historico', token);
  return Array.isArray(data) ? data : [];
}

export function createClientApi(token: string): ClientApi {
  return {
    createClient(payload) {
      return request<{ id: string }>('/clients', token, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    uploadFile(clientId, file) {
      return withRetry(() => postFile(token, clientId, file));
    },
    createComment(clientId, text) {
      return request<{ id: string }>(`/triagem/clients/${clientId}/comments`, token, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
    },
  };
}

async function postFile(token: string, clientId: string, file: LocalFile): Promise<{ id: string }> {
  // uploadAsync faz streaming do arquivo direto do disco — muito mais estável que
  // fetch+FormData para arquivos grandes (fotos/PDFs de dezenas de MB) em rede móvel.
  const result = await FileSystem.uploadAsync(`${API_URL}/clients/${clientId}/attachments`, file.uri, {
    httpMethod: 'POST',
    uploadType: FileSystem.FileSystemUploadType.MULTIPART,
    fieldName: 'file',
    mimeType: file.mime || 'application/octet-stream',
    parameters: file.label ? { documentLabel: file.label } : {},
    headers: { Authorization: `Bearer ${token}` },
  });
  if (result.status === 401) throw unauthorizedError();
  if (result.status === 413) throw new ApiError('Arquivo excede o tamanho máximo permitido.', 413);
  if (result.status < 200 || result.status >= 300) {
    let body: { message?: string | string[] } = {};
    try {
      body = JSON.parse(result.body || '{}') as { message?: string | string[] };
    } catch {
      body = {};
    }
    const raw = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new ApiError(raw || `Falha no envio (erro ${result.status}).`, result.status);
  }
  return JSON.parse(result.body) as { id: string };
}

export async function fetchUpdate(localVersion: string): Promise<AppUpdate | null> {
  if (!VERSION_URL) return null;
  try {
    const response = await fetch(VERSION_URL);
    if (!response.ok) return null;
    return readUpdate(await response.json(), localVersion);
  } catch {
    return null;
  }
}
