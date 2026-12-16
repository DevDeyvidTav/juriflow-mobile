/** Hermes/RN não aceita `new Blob([Uint8Array])`; Node/web costumam aceitar. */
export function canMaterializeUploadBlob(): boolean {
  if (typeof Blob === 'undefined') return false;
  try {
    new Blob([new Uint8Array([1])], { type: 'application/octet-stream' });
    return true;
  } catch {
    return false;
  }
}