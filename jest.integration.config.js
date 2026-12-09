/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/tests/integration/jest.preamble.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/integration/jest.setup.ts'],
  testMatch: ['<rootDir>/tests/integration/**/*.integration.test.ts'],
  testTimeout: 60_000,
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg))',
  ],
};