/**
 * Backend auth endpoints are intentionally undefined until their request and
 * response schemas are confirmed. Add them here with baseApi.injectEndpoints.
 */
export class AuthApiUnavailableError extends Error {
  constructor() {
    super(
      'Backend authentication is not available until its API contract is implemented.',
    );
    this.name = 'AuthApiUnavailableError';
  }
}

export async function loginWithBackend(): Promise<never> {
  throw new AuthApiUnavailableError();
}
