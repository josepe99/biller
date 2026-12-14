import '@testing-library/jest-dom/vitest'

// Vitest already sets NODE_ENV=test. Tests must never talk to the real world:
// no mail, no payment terminal, no S3 (each integration test mocks what it needs).
