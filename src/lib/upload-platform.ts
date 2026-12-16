/** Android/iOS: FormData do RN só aceita `{ uri, name, type }`, não Blob/File. */
export function usesNativeMultipartFile(): boolean {
  try {
    const { Platform } = require('react-native') as { Platform: { OS: string } };
    return Platform.OS === 'ios' || Platform.OS === 'android';
  } catch {
    return false;
  }
}