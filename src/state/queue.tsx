import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createClientApi, fetchCatalog, fetchHistory } from '../data/api';
import { deleteCadastroFiles } from '../data/files';
import { openStore, type AppStore } from '../data/sqlite-store';
import { recoverStuck, syncAll, syncById } from '../lib/sync';
import type { Cadastro, Catalog, CloudClient, Session } from '../lib/types';
import { useOnline } from './useOnline';

const EMPTY_CATALOG: Catalog = { kanbans: [], benefits: [] };

type QueueApi = {
  ready: boolean;
  storeError: string;
  online: boolean;
  syncing: boolean;
  catalogLoading: boolean;
  items: Cadastro[];
  history: CloudClient[];
  catalog: Catalog;
  save: (item: Cadastro) => Promise<void>;
  remove: (id: string) => Promise<void>;
  syncNow: () => Promise<void>;
  syncOne: (id: string) => Promise<void>;
};

const QueueContext = createContext<QueueApi | null>(null);

export function QueueProvider({ session, children }: { session: Session; children: ReactNode }) {
  const online = useOnline();
  const [store, setStore] = useState<AppStore | null>(null);
  const [items, setItems] = useState<Cadastro[]>([]);
  const [history, setHistory] = useState<CloudClient[]>([]);
  const [catalog, setCatalog] = useState<Catalog>(EMPTY_CATALOG);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [storeError, setStoreError] = useState('');
  const running = useRef(false);
  const storeRef = useRef<AppStore | null>(null);

  const reload = useCallback(async (current: AppStore) => {
    const all = await current.list();
    setItems(all.filter((item) => item.userId === session.user.id));
  }, [session.user.id]);

  useEffect(() => {
    let alive = true;
    setStoreError('');
    openStore()
      .then(async (opened) => {
        await recoverStuck(opened);
        if (!alive) return;
        storeRef.current = opened;
        setStore(opened);
        await reload(opened);
        const cached = await opened.readCatalog();
        const cachedHistory = await opened.readHistory();
        if (!alive) return;
        if (cached) setCatalog(cached);
        if (cached?.benefits.length) setCatalogLoading(false);
        setHistory(cachedHistory);
      })
      .catch((error) => {
        if (!alive) return;
        const text =
          error instanceof Error && error.message
            ? error.message
            : 'Não foi possível abrir o armazenamento local. Feche o app por completo e abra de novo.';
        setStoreError(text);
        setCatalogLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [reload]);

  useEffect(() => {
    if (!store) return;
    if (!online) {
      setCatalogLoading(false);
      return;
    }
    let alive = true;
    fetchCatalog(session.token)
      .then(async (fresh) => {
        const current = (await store.readCatalog()) ?? EMPTY_CATALOG;
        const next = {
          kanbans: fresh.kanbans ?? current.kanbans,
          benefits: fresh.benefits ?? current.benefits,
        };
        await store.saveCatalog(next);
        if (alive) setCatalog(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setCatalogLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [store, online, session.token]);

  const refreshHistory = useCallback(async (current: AppStore) => {
    if (!online) return;
    try {
      const fresh = await fetchHistory(session.token);
      await current.saveHistory(fresh);
      setHistory(fresh);
    } catch {
      const cached = await current.readHistory();
      setHistory(cached);
    }
  }, [online, session.token]);

  useEffect(() => {
    if (!store || !online) return;
    void refreshHistory(store);
  }, [store, online, refreshHistory]);

  const syncNow = useCallback(async () => {
    const current = storeRef.current;
    if (!current || running.current || !online) return;
    running.current = true;
    setSyncing(true);
    try {
      await syncAll(current, createClientApi(session.token), true, session.user.id, () => reload(current));
      await refreshHistory(current);
    } finally {
      running.current = false;
      setSyncing(false);
      await reload(current);
    }
  }, [online, refreshHistory, reload, session.token, session.user.id]);

  useEffect(() => {
    if (store && online) void syncNow();
  }, [store, online, syncNow]);

  async function syncOne(id: string) {
    const current = storeRef.current;
    if (!current || running.current || !online) return;
    running.current = true;
    setSyncing(true);
    try {
      await syncById(current, createClientApi(session.token), id, () => reload(current));
      await refreshHistory(current);
    } finally {
      running.current = false;
      setSyncing(false);
      await reload(current);
    }
  }

  async function save(item: Cadastro) {
    const current = storeRef.current;
    if (!current) throw new Error('Armazenamento ainda não está pronto.');
    await current.save(item);
    await reload(current);
  }

  async function remove(id: string) {
    const current = storeRef.current;
    if (!current) return;
    await current.remove(id);
    await deleteCadastroFiles(id);
    await reload(current);
  }

  return (
    <QueueContext.Provider
      value={{
        ready: Boolean(store),
        storeError,
        online,
        syncing,
        catalogLoading,
        items,
        history,
        catalog,
        save,
        remove,
        syncNow,
        syncOne,
      }}
    >
      {children}
    </QueueContext.Provider>
  );
}

export function useQueue(): QueueApi {
  const value = useContext(QueueContext);
  if (!value) throw new Error('Fila indisponível.');
  return value;
}
