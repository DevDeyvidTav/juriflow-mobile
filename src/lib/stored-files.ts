import { createId } from './id';
import type { LocalFile } from './types';
import type { PickedFile } from '../data/pick-file';

export type DraftFile = PickedFile & { label: string };

export type KeepFileFn = (
  cadastroId: string,
  fileId: string,
  fromUri: string,
  name: string,
) => Promise<string>;

export async function persistDraftFiles(
  cadastroId: string,
  files: Record<string, DraftFile[]>,
  keep: KeepFileFn,
): Promise<LocalFile[]> {
  const stored: LocalFile[] = [];
  for (const group of Object.values(files)) {
    for (const file of group) {
      const fileId = createId();
      stored.push({
        id: fileId,
        label: file.label,
        name: file.name,
        mime: file.mime,
        uri: await keep(cadastroId, fileId, file.uri, file.name),
      });
    }
  }
  return stored;
}