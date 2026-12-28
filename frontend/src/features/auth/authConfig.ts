export const isMockAuthEnabled =
  import.meta.env.DEV && import.meta.env.VITE_ENABLE_MOCK_AUTH === 'true';
