import { ApiError } from './api-error';
import type { Cadastro, CadastroStore, ClientApi } from './types';

function errorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) {
    return 'Sessão expirada. Entre novamente no aplicativo para continuar o envio.';
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Falha ao sincronizar. Verifique sua internet.';
}

export async function recoverStuck(store: CadastroStore): Promise<void> {
  const items = await store.list();
  for (const item of items) {
    if (item.status === 'syncing') {
      await store.save({ ...item, status: 'pending' });
    }
  }
}

export async function syncById(
  store: CadastroStore,
  api: ClientApi,
  id: string,
  onUpdate?: () => Promise<void>,
): Promise<void> {
  const start = await store.get(id);
  if (!start || start.status === 'synced') return;

  await store.save({ ...start, status: 'syncing', error: undefined });
  await onUpdate?.();

  let remoteId = start.remoteId;
  try {
    if (!remoteId) {
      const created = await api.createClient(start.payload);
      remoteId = created.id;
      const current = await store.get(id);
      if (!current) return;
      await store.save({ ...current, status: 'syncing', remoteId, error: undefined });
      await onUpdate?.();
    }

    const withRemote = await store.get(id);
    if (!withRemote) return;
    const failures: string[] = [];
    for (const file of withRemote.files) {
      if (file.remoteId) continue;
      try {
        const uploaded = await api.uploadFile(remoteId, file);
        const latest = await store.get(id);
        if (!latest) return;
        const files = latest.files.map((item) =>
          item.id === file.id ? { ...item, remoteId: uploaded.id } : item,
        );
        await store.save({ ...latest, files, status: 'syncing', remoteId, error: undefined });
        await onUpdate?.();
      } catch (fileError) {
        // 401 derruba a sessão: interrompe tudo para o usuário entrar de novo.
        if (fileError instanceof ApiError && fileError.status === 401) throw fileError;
        // Um anexo com problema não impede o envio dos demais.
        failures.push(`${file.label || file.name}: ${errorText(fileError)}`);
        await onUpdate?.();
      }
    }

    const ready = await store.get(id);
    if (!ready) return;
    const comment = ready.comment?.trim();
    if (comment && !ready.commentSent) {
      try {
        await api.createComment(remoteId, comment);
        const commented = await store.get(id);
        if (!commented) return;
        await store.save({ ...commented, commentSent: true, status: 'syncing', remoteId, error: undefined });
        await onUpdate?.();
      } catch (commentError) {
        if (commentError instanceof ApiError && commentError.status === 401) throw commentError;
        failures.push(`Comentário: ${errorText(commentError)}`);
      }
    }

    const done = await store.get(id);
    if (!done) return;
    const pendingFiles = done.files.filter((f) => !f.remoteId);
    if (failures.length > 0 || pendingFiles.length > 0) {
      const summary = failures.slice(0, 2).join(' · ');
      await store.save({
        ...done,
        status: 'error',
        remoteId,
        error:
          failures.length > 0
            ? `${pendingFiles.length} anexo(s) pendente(s) de envio. ${summary}`
            : `${pendingFiles.length} anexo(s) pendente(s) de envio.`,
      });
      await onUpdate?.();
      return;
    }
    await store.save({ ...done, status: 'synced', remoteId, error: undefined });
    await onUpdate?.();
  } catch (error) {
    const latest = await store.get(id);
    if (!latest) return;
    await store.save({
      ...latest,
      status: 'error',
      remoteId: latest.remoteId ?? remoteId,
      error: errorText(error),
    });
    await onUpdate?.();
  }
}

export async function syncAll(
  store: CadastroStore,
  api: ClientApi,
  online: boolean,
  userId: string,
  onUpdate?: () => Promise<void>,
): Promise<void> {
  if (!online) return;
  const items = await store.list();
  for (const item of items) {
    if (item.userId !== userId) continue;
    if (item.status === 'synced') continue;
    await syncById(store, api, item.id, onUpdate);
  }
}

export function countByStatus(items: Cadastro[]) {
  return {
    pending: items.filter((item) => item.status === 'pending').length,
    syncing: items.filter((item) => item.status === 'syncing').length,
    synced: items.filter((item) => item.status === 'synced').length,
    error: items.filter((item) => item.status === 'error').length,
  };
}
