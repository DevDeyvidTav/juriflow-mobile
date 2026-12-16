jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

import { usesNativeMultipartFile } from '../../src/lib/upload-platform';

describe('upload-platform', () => {
  it('detecta runtime nativo para multipart { uri, name, type }', () => {
    expect(usesNativeMultipartFile()).toBe(true);
  });
});