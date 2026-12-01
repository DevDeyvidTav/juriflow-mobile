type Listener = () => void;

const listeners = new Set<Listener>();

/** Disparado quando a API responde 401 em uma chamada autenticada (token expirado/inválido). */
export function emitUnauthorized(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // ignora erro de listener
    }
  }
}

export function onUnauthorized(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
