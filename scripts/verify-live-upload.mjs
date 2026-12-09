/**
 * Smoke na API real (mesmo contrato do app mobile). Sem imports do React Native.
 */
import { readFileSync, writeFileSync, mkdtempSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const API_URL = (process.env.API_URL || process.env.EXPO_PUBLIC_API_URL || 'https://api.paadvocacia.com').replace(
  /\/$/,
  '',
);
const EMAIL = process.env.TEST_EMAIL || '';
const PASSWORD = process.env.TEST_PASSWORD || '';

if (!EMAIL || !PASSWORD) {
  console.error('Defina TEST_EMAIL e TEST_PASSWORD');
  process.exit(1);
}

async function request(path, token, init = {}) {
  const headers = {
    ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(init.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${init.method || 'GET'} ${path} → ${response.status}: ${body.slice(0, 500)}`);
  }
  return response.json();
}

function randomCpf() {
  return Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join('');
}

const clientName = `TESTE MOBILE CURSOR ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Recife' })}`;

const dir = mkdtempSync(join(tmpdir(), 'juriflow-live-'));
const pdfPath = join(dir, 'doc-teste.pdf');
writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

const login = await request('/auth/login', null, {
  method: 'POST',
  body: JSON.stringify({ email: EMAIL.trim().toLowerCase(), password: PASSWORD }),
});
const token = login.access_token;
console.log('Login OK');

const kanbans = await request('/kanban-boards', token);
const kanban = kanbans.find((k) => k.slug === 'principal') ?? kanbans[0];
if (!kanban) throw new Error('Sem kanban');

const requestId = `mobile-cursor-${Date.now()}`;
const cpf = randomCpf();

const client = await request('/clients', token, {
  method: 'POST',
  body: JSON.stringify({
    name: clientName,
    cpf,
    maritalStatus: 'Solteiro(a)',
    address: 'Rua Teste Automatizado, 1',
    city: 'Recife',
    accessMethod: 'Teste',
    referencePoint: 'Teste Cursor',
    primaryContact: '(81) 90000-0001',
    hasINSSRequest: 'NAO',
    hasJusticeRequest: 'NAO',
    targetBenefit: 'Aposentadoria',
    indication: 'Teste upload mobile',
    captureDate: new Date().toISOString().slice(0, 10),
    kanbanId: kanban.id,
    clientRequestId: requestId,
  }),
});

const fd = new FormData();
const bytes = readFileSync(pdfPath);
fd.append('file', new Blob([bytes], { type: 'application/pdf' }), 'doc-teste.pdf');
fd.append('documentLabel', 'RG');

const up = await fetch(`${API_URL}/clients/${client.id}/attachments`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: fd,
});
const upBody = await up.text();
if (!up.ok) throw new Error(`Upload falhou: ${up.status} ${upBody.slice(0, 300)}`);
const attachment = JSON.parse(upBody);

console.log('');
console.log('=== CADASTRO DE TESTE CRIADO ===');
console.log('Nome do cliente (use para apagar):');
console.log(clientName);
console.log('');
console.log(`clientId: ${client.id}`);
console.log(`attachmentId: ${attachment.id}`);
console.log(`CPF (só teste): ${cpf}`);
console.log(`Arquivo PDF: ${statSync(pdfPath).size} bytes enviados`);