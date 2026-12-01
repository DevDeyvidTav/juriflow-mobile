import * as DocumentPicker from 'expo-document-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { mimeFromName } from '../lib/benefits';
import { fileSize } from './files';

export type PickedFile = {
  name: string;
  mime: string;
  uri: string;
  size: number;
};

async function picked(
  name: string | null | undefined,
  mime: string | null | undefined,
  uri: string,
  size?: number | null,
): Promise<PickedFile> {
  const safeName = name?.trim() || 'arquivo';
  return {
    name: safeName,
    mime: mime || mimeFromName(safeName),
    uri,
    size: size && size > 0 ? size : await fileSize(uri),
  };
}

/**
 * Comprime a foto no aparelho antes de entrar na fila. Fotos de câmera chegam a
 * 5–15 MB e derrubavam o envio em rede móvel; após compressão ficam ~200–600 KB.
 */
async function compressPhoto(uri: string): Promise<{ uri: string; size: number }> {
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: 1600 } }],
    { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG },
  );
  return { uri: result.uri, size: await fileSize(result.uri) };
}

export async function pickFromCamera(): Promise<PickedFile | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Permita o uso da câmera para fotografar o documento.');
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  const compressed = await compressPhoto(asset.uri);
  return await picked(jpegName(asset.fileName), 'image/jpeg', compressed.uri, compressed.size);
}

function jpegName(name: string | null | undefined): string {
  const base = (name?.trim() || 'foto').replace(/\.[a-z0-9]+$/i, '');
  return `${base}.jpg`;
}

export async function pickFromLibrary(): Promise<PickedFile | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  const compressed = await compressPhoto(asset.uri);
  return await picked(jpegName(asset.fileName), 'image/jpeg', compressed.uri, compressed.size);
}

export async function pickDocument(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/jpeg', 'image/png'],
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  return await picked(asset.name, asset.mimeType, asset.uri, asset.size);
}
