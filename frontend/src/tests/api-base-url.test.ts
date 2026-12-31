import { describe, expect, it } from 'vitest';

import { resolveApiBaseUrl } from '../api/apiBaseUrl';

describe('resolveApiBaseUrl', () => {
  it('keeps localhost when the page is opened on localhost', () => {
    expect(resolveApiBaseUrl('http://localhost:8000/api/v1', 'localhost')).toBe(
      'http://localhost:8000/api/v1',
    );
  });

  it('uses 127.0.0.1 for the API when the page is opened on 127.0.0.1', () => {
    expect(resolveApiBaseUrl('http://localhost:8000/api/v1', '127.0.0.1')).toBe(
      'http://127.0.0.1:8000/api/v1',
    );
  });

  it('leaves a non-loopback API host unchanged', () => {
    expect(
      resolveApiBaseUrl('https://api.example.test/api/v1', '127.0.0.1'),
    ).toBe('https://api.example.test/api/v1');
  });
});
