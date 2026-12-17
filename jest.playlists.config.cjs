// Keep focused contract/UI tests runnable despite the upstream native preset peer gap.
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/*.test.ts', '<rootDir>/tests/*.test.tsx'],
  transform: { '^.+\\.tsx?$': '<rootDir>/tests/transform.cjs' },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    '^react-test-renderer$': require.resolve('react-test-renderer', {
      paths: [require.resolve('jest-expo/package.json')],
    }),
  },
};
