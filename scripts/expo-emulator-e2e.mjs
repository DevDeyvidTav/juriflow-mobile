/**
 * E2E Expo Go no emulador — usa colar (clipboard) para evitar sugestões do teclado.
 */
import { execSync } from 'child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { setTimeout as sleep } from 'timers/promises';

const EMAIL = process.env.TEST_EMAIL;
const PASSWORD = process.env.TEST_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error('Defina TEST_EMAIL e TEST_PASSWORD');
  process.exit(1);
}

const CLIENT_NAME = `TESTE EXPO FLUXO ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Recife' })}`;
const CPF = Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join('');
const COMMENT = 'Teste E2E completo no Expo Go — cadastro com PDF pelo app mobile.';

function adb(cmd) {
  execSync(`adb ${cmd}`, { stdio: 'pipe' });
}
function tap(x, y) {
  adb(`shell input tap ${Math.round(x)} ${Math.round(y)}`);
}
function swipeDown() {
  adb('shell input swipe 540 2000 540 500 400');
}
function swipeUp() {
  adb('shell input swipe 540 600 540 2000 350');
}
function key(code) {
  adb(`shell input keyevent ${code}`);
}
function clipboard(text) {
  const safe = text.replace(/"/g, '\\"');
  adb(`shell cmd clipboard set-text "${safe}"`);
}
function paste() {
  key(279);
}

function dumpNodes() {
  adb('shell uiautomator dump /sdcard/ui.xml');
  adb('pull /sdcard/ui.xml tests/integration/ui-dump.xml');
  const xml = readFileSync('tests/integration/ui-dump.xml', 'utf8');
  const nodes = [];
  const re = /<node [^>]*>/g;
  let tag;
  while ((tag = re.exec(xml))) {
    const chunk = tag[0];
    const text = /text="([^"]*)"/.exec(chunk)?.[1] || '';
    const id = /resource-id="([^"]*)"/.exec(chunk)?.[1] || '';
    const bounds = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(chunk);
    if (!bounds) continue;
    nodes.push({
      text,
      id,
      cx: Math.round((Number(bounds[1]) + Number(bounds[3])) / 2),
      cy: Math.round((Number(bounds[2]) + Number(bounds[4])) / 2),
    });
  }
  return nodes;
}

function find(nodes, opts) {
  return nodes.find((n) => {
    if (opts.idIncludes && n.id.includes(opts.idIncludes)) return true;
    if (opts.text && n.text === opts.text) return true;
    if (opts.textIncludes && n.text.includes(opts.textIncludes)) return true;
    return false;
  });
}

async function tapFind(opts, { scrolls = 10 } = {}) {
  for (let i = 0; i <= scrolls; i += 1) {
    const n = find(dumpNodes(), opts);
    if (n) {
      tap(n.cx, n.cy);
      return n;
    }
    swipeDown();
    await sleep(500);
  }
  throw new Error(`Elemento não encontrado: ${JSON.stringify(opts)}`);
}

async function pasteInto(opts, value, { scrolls = 10 } = {}) {
  await tapFind(opts, { scrolls });
  await sleep(400);
  clipboard(value);
  await sleep(250);
  paste();
  await sleep(400);
  key(4);
}

async function verifyCloud() {
  const API = 'https://api.paadvocacia.com';
  const login = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL.trim().toLowerCase(), password: PASSWORD }),
  }).then((r) => r.json());
  const token = login.access_token;
  const list = await fetch(`${API}/clients?scope=historico`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then((r) => r.json());
  const hit = (Array.isArray(list) ? list : []).find((c) => c.name === CLIENT_NAME);
  return { found: Boolean(hit), clientId: hit?.id, attachments: hit?.attachments?.length ?? 0 };
}

console.log('=== E2E Expo Go (clipboard) ===');
console.log('Cliente:', CLIENT_NAME);
console.log('CPF:', CPF);

const pdfDir = mkdtempSync(join(tmpdir(), 'expo-e2e-'));
writeFileSync(join(pdfDir, 'expo-test-doc.pdf'), '%PDF-1.4\n%EOF\n');
adb(`push "${join(pdfDir, 'expo-test-doc.pdf').replace(/\\/g, '/')}" /sdcard/Download/expo-test-doc.pdf`);

for (let i = 0; i < 4; i++) key(4);
adb('shell am start -a android.intent.action.VIEW -d "exp://192.168.0.5:8081"');
await sleep(15);

function isLoggedIn() {
  const n = dumpNodes();
  return n.some((x) => x.text === 'Novo cadastro' || x.text.includes('Cadastro de Cliente'));
}

if (!isLoggedIn()) {
  await pasteInto({ text: 'seu@email.com' }, EMAIL, { scrolls: 3 });
  await pasteInto({ text: 'Sua senha' }, PASSWORD, { scrolls: 3 });
  await tapFind({ text: 'Entrar' }, { scrolls: 3 });
  await sleep(12);
  if (!isLoggedIn()) throw new Error('Não foi possível entrar no app no emulador.');
}

await tapFind({ text: 'Novo cadastro' }, { scrolls: 0 });
for (let i = 0; i < 6; i++) {
  swipeUp();
  await sleep(250);
}

async function pasteAt(x, y, value) {
  tap(x, y);
  await sleep(450);
  clipboard(value);
  await sleep(250);
  paste();
  await sleep(350);
  key(4);
}

// Layout conhecido no Pixel 7a com formulário no topo
await pasteAt(541, 1526, CLIENT_NAME);
await pasteAt(541, 2139, CPF);
tap(541, 2330);
await sleep(600);
await tapFind({ textIncludes: 'Solteiro(a)' }, { scrolls: 6 });

for (let i = 0; i < 3; i++) {
  swipeDown();
  await sleep(350);
}
await pasteInto({ textIncludes: 'número, bairro' }, 'Rua Expo E2E 100', { scrolls: 4 });
await pasteInto({ text: 'Cidade' }, 'Recife', { scrolls: 4 });
await pasteInto({ textIncludes: 'carro, moto' }, 'Onibus', { scrolls: 6 });
await pasteInto({ textIncludes: 'Próximo' }, 'Praca Expo', { scrolls: 6 });
await pasteInto({ textIncludes: '00000-0000' }, '81999990099', { scrolls: 6 });

for (let i = 0; i < 5; i++) {
  swipeDown();
  await sleep(350);
}
await tapFind({ textIncludes: 'tipo de benefício' }, { scrolls: 15 });
await sleep(800);
const benefit = find(dumpNodes(), { textIncludes: 'Aposentadoria' });
if (benefit) tap(benefit.cx, benefit.cy);
await sleep(1000);

for (let i = 0; i < 4; i++) {
  swipeDown();
  await sleep(350);
}
await pasteInto({ textIncludes: 'Quem indicou' }, 'Teste Expo App', { scrolls: 15 });
await pasteInto({ textIncludes: 'DD/MM/AAAA' }, '09/12/2026', { scrolls: 15 });

if (find(dumpNodes(), { textIncludes: 'Arquivos do cliente' })) {
  await tapFind({ textIncludes: 'Arquivos do cliente' }, { scrolls: 20 });
  await sleep(500);
  const folder = find(dumpNodes(), { text: 'RG' }) || find(dumpNodes(), { textIncludes: 'pasta' });
  if (folder) tap(folder.cx, folder.cy);
  await sleep(500);
  const arquivo = find(dumpNodes(), { text: 'Arquivo' });
  if (arquivo) tap(arquivo.cx, arquivo.cy);
  await sleep(2500);
  const doc = find(dumpNodes(), { textIncludes: 'expo-test-doc' });
  if (doc) tap(doc.cx, doc.cy);
  else {
    const downloads = find(dumpNodes(), { textIncludes: 'Download' });
    if (downloads) tap(downloads.cx, downloads.cy);
    await sleep(1500);
    const doc2 = find(dumpNodes(), { textIncludes: 'expo-test-doc' });
    if (doc2) tap(doc2.cx, doc2.cy);
  }
  await sleep(1500);
  key(4);
}

await tapFind({ text: 'Guardar cadastro' }, { scrolls: 20 });
await sleep(1500);
await pasteInto({ textIncludes: 'cliente pediu' }, COMMENT, { scrolls: 3 });
await tapFind({ text: 'Cadastrar cliente' }, { scrolls: 3 });
await sleep(20);

await tapFind({ text: 'Histórico' }, { scrolls: 3 });
await sleep(4);

const ui = dumpNodes();
const localOk =
  ui.some((n) => n.text.includes('Sincronizado')) ||
  ui.some((n) => n.text.includes(CLIENT_NAME.slice(0, 14)));

let cloud = { found: false, attachments: 0 };
try {
  cloud = await verifyCloud();
} catch (e) {
  console.error('Verificação na nuvem:', e.message);
}

console.log('');
console.log('=== RESULTADO ===');
console.log('Nome para apagar:', CLIENT_NAME);
console.log('CPF (teste):', CPF);
console.log('Fila local (sincronizado/nome):', localOk ? 'SIM' : 'verifique no emulador');
console.log('Nuvem (histórico API):', cloud.found ? `SIM — ${cloud.attachments} anexo(s) — id ${cloud.clientId}` : 'NÃO encontrado ainda');
ui
  .filter((n) => n.text && /Sincron|TESTE EXPO|erro|anexo/i.test(n.text))
  .slice(0, 10)
  .forEach((n) => console.log(' UI:', n.text));