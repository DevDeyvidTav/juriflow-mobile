import { filledForm } from '../unit/helpers';
import { createMemoryStore } from '../../src/data/memory-store';
import { buildPayload } from '../../src/lib/payload';
import { persistDraftFiles } from '../../src/lib/stored-files';
import { syncById } from '../../src/lib/sync';
import type { Cadastro, ClientApi, LocalFile } from '../../src/lib/types';

describe('cadastro com anexos até a nuvem', () => {
  it('persiste os arquivos na fila local e envia todos depois de criar o cliente', async () => {
    const kept: { cadastroId: string; from: string; name: string }[] = [];
    const stored = await persistDraftFiles(
      'local-42',
      {
        RG: [
          {
            label: 'RG',
            name: 'rg.pdf',
            mime: 'application/pdf',
            uri: 'content://picker/rg.pdf',
            size: 12_000,
          },
        ],
        CPF: [
          {
            label: 'CPF',
            name: 'cpf.jpg',
            mime: 'image/jpeg',
            uri: 'file:///cache/cpf.jpg',
            size: 8000,
          },
        ],
      },
      async (cadastroId, _fileId, fromUri, name) => {
        kept.push({ cadastroId, from: fromUri, name });
        return `file:///data/cadastros/${cadastroId}/${name}`;
      },
    );

    expect(kept).toHaveLength(2);
    expect(stored.map((f) => f.label)).toEqual(['RG', 'CPF']);
    expect(stored.every((f) => f.uri.startsWith('file:///data/cadastros/local-42/'))).toBe(true);

    const item: Cadastro = {
      id: 'local-42',
      status: 'pending',
      userId: 'user-1',
      userName: 'Captador',
      savedAt: '2026-12-09T12:00:00.000Z',
      kanbanId: 'kanban-1',
      kanbanName: 'Principal',
      payload: buildPayload(filledForm(), 'kanban-1', 'local-42'),
      files: stored,
      comment: 'Cliente com documentos',
      commentSent: false,
    };

    const store = createMemoryStore([item]);
    const uploads: { clientId: string; file: LocalFile }[] = [];
    const api: ClientApi = {
      async createClient() {
        return { id: 'remote-42' };
      },
      async uploadFile(clientId, file) {
        uploads.push({ clientId, file });
        return { id: `att-${file.id}` };
      },
      async createComment() {
        return { id: 'comment-1' };
      },
    };

    await syncById(store, api, 'local-42');

    const saved = await store.get('local-42');
    expect(saved?.status).toBe('synced');
    expect(saved?.files.every((f) => f.remoteId)).toBe(true);
    expect(uploads).toHaveLength(2);
    expect(uploads.map((u) => u.file.id).sort()).toEqual(stored.map((f) => f.id).sort());
    expect(uploads.every((u) => u.clientId === 'remote-42')).toBe(true);
  });

  it('não marca sincronizado se nenhum anexo foi enviado com sucesso', async () => {
    const files: LocalFile[] = [
      {
        id: 'f1',
        label: 'RG',
        name: 'rg.pdf',
        mime: 'application/pdf',
        uri: 'file:///data/rg.pdf',
      },
    ];
    const item: Cadastro = {
      id: 'local-9',
      status: 'pending',
      userId: 'user-1',
      userName: 'Captador',
      savedAt: '2026-12-09T12:00:00.000Z',
      kanbanId: 'kanban-1',
      kanbanName: 'Principal',
      payload: buildPayload(filledForm(), 'kanban-1', 'local-9'),
      files,
    };
    const store = createMemoryStore([item]);
    const api: ClientApi = {
      async createClient() {
        return { id: 'remote-9' };
      },
      async uploadFile() {
        throw new Error('Arquivo obrigatório.');
      },
      async createComment() {
        return { id: 'c' };
      },
    };

    await syncById(store, api, 'local-9');
    const saved = await store.get('local-9');
    expect(saved?.status).toBe('error');
    expect(saved?.remoteId).toBe('remote-9');
    expect(saved?.files[0]?.remoteId).toBeUndefined();
  });
});