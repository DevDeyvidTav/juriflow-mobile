/**
 * Smoke test contra API real: login → cria cliente → upload multipart (mesmo contrato do app).
 * Uso: npx tsx scripts/verify-live-upload.ts
 * Env: API_URL, TEST_EMAIL, TEST_PASSWORD (opcional; defaults de seed local / produção captador).
 */
import { readFileSync, writeFileSync, mkdtempSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  createFetchMultipartTransport,
  uploadLocalAttachment,
  type UploadTransport,
} from '../src/lib/upload-attachment';

const API_URL = (process.env.API_URL || process.env.EXPO_PUBLIC_API_URL || 'https://api.paadvocacia.com').replace(
  /\/$/,
  '',
);
const EMAIL = process.env.TEST_EMAIL || 'captador@parceiro.com';
const PASSWORD = process.env.TEST_PASSWORD || 'captador123';

function nodeBlobTransport(): UploadTransport {
  return async ({ url, token, file }) => {
    const fd = new FormData();
    const path = file.uri.startsWith('file://') ? file.uri.slice(7) : file.uri;
    const bytes = readFileSync(path);
    fd.append('file', new Blob([bytes], { type: file.mime }), file.name);
    if (file.label?.trim()) fd.append('documentLabel', file.label.trim());
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    return { status: response.status, body: await response.text() };
  };
}

async function request<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${init.method || 'GET'} ${path} → ${response.status}: ${body.slice(0, 400)}`);
  }
  return response.json() as Promise<T>;
}

function randomCpf(): string {
  const n = () => Math.floor(Math.random() * 10);
  return Array.from({ length: 11 }, n).join('');
}

async function main() {
  console.log(`API: ${API_URL}`);
  const login = await request<{ access_token: string }>('/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ email: EMAIL.trim().toLowerCase(), password: PASSWORD }),
  });
  const token = login.access_token;
  console.log('Login OK');

  const kanbans = await request<{ id: string; slug?: string; name: string }[]>('/kanban-boards', token);
  if (!kanbans.length) throw new Error('Nenhum kanban disponível.');
  const kanban = kanbans.find((k) => k.slug === 'principal') ?? kanbans[0];
  const requestId = `cursor-verify-${Date.now()}`;
  const cpf = randomCpf();

  const client = await request<{ id: string }>('/clients', token, {
    method: 'POST',
    body: JSON.stringify({
      name: `TESTE MOBILE CURSOR ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Recife' })}`,
      cpf,
      maritalStatus: 'Solteiro(a)',
      address: 'Rua Teste, 1',
      city: 'Recife',
      accessMethod: 'Teste',
      referencePoint: 'Teste',
      primaryContact: '(81) 90000-0000',
      hasINSSRequest: 'NAO',
      hasJusticeRequest: 'NAO',
      targetBenefit: 'Aposentadoria',
      indication: 'Smoke test Cursor',
      captureDate: new Date().toISOString().slice(0, 10),
      kanbanId: kanban.id,
      clientRequestId: requestId,
    }),
  });
  console.log(`Cliente criado: ${client.id} (kanban ${kanban.name})`);

  const dir = mkdtempSync(join(tmpdir(), 'juriflow-upload-'));
  const pdfPath = join(dir, 'doc-teste.pdf');
  const pdfBody = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n';
  writeFileSync(pdfPath, pdfBody);
  const fileUri = `file://${pdfPath.replace(/\\/g, '/')}`;

  const file = {
    id: 'verify-1',
    label: 'RG',
    name: 'doc-teste.pdf',
    mime: 'application/pdf',
    uri: fileUri,
  };

  const viaBlob = await uploadLocalAttachment(API_URL, token, client.id, file, nodeBlobTransport(), async (uri) => {
    const path = uri.startsWith('file://') ? uri.slice(7) : uri;
    try {
      const st = statSync(path);
      return { exists: true, size: st.size };
    } catch {
      return { exists: false };
    }
  });
  console.log(`Upload (Blob/FormData, equivalente ao app): attachmentId=${viaBlob.id}`);

  const transport = createFetchMultipartTransport();
  try {
    await transport({ url: `${API_URL}/clients/${client.id}/attachments`, token, file });
    console.log('Transport createFetchMultipartTransport: executou (ambiente pode não suportar uri RN em Node).');
  } catch (e) {
    console.log(
      `Transport createFetchMultipartTransport no Node: esperado falhar sem runtime RN — ${e instanceof Error ? e.message : e}`,
    );
  }

  console.log('\n✓ Smoke OK: cadastro + anexo aceitos pela API de produção.');
  console.log(`  Limpeza manual se quiser: cliente ${client.id} / CPF ${cpf}`);
}

main().catch((err) => {
  console.error('\n✗ Smoke falhou:', err instanceof Error ? err.message : err);
  process.exit(1);
});