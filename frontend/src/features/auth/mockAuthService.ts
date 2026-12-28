interface MockUser {
  id: string;
  mobile: string;
  displayName: string;
  role: 'passenger' | 'expert';
  password: string;
  token: string;
}

export interface MockAuthResult {
  token: string;
  user: {
    id: string;
    role: 'passenger' | 'agent';
  };
}

const mockUsers: MockUser[] = [
  {
    id: 'mock-passenger-1',
    mobile: '09120000001',
    displayName: 'Passenger Demo',
    role: 'passenger',
    password: 'Passenger@123',
    token: 'mock-auth:passenger:local',
  },
  {
    id: 'mock-expert-1',
    mobile: '09120000002',
    displayName: 'Expert Demo',
    role: 'expert',
    password: 'Expert@123',
    token: 'mock-auth:expert:local',
  },
];

function normalizeMobile(mobile: string): string {
  const compact = mobile.replace(/[\s()-]/g, '');
  return compact.startsWith('+98') ? `0${compact.slice(3)}` : compact;
}

function toMockAuthResult(user: MockUser): MockAuthResult {
  return {
    token: user.token,
    user: {
      id: user.id,
      role: user.role === 'expert' ? 'agent' : 'passenger',
    },
  };
}

export async function loginWithMockCredentials(
  mobile: string,
  password: string,
): Promise<MockAuthResult | null> {
  const user = mockUsers.find(
    (account) =>
      account.mobile === normalizeMobile(mobile) &&
      account.password === password,
  );

  return user ? toMockAuthResult(user) : null;
}

export function restoreMockUser(token: string): MockAuthResult['user'] | null {
  const user = mockUsers.find((account) => account.token === token);
  return user ? toMockAuthResult(user).user : null;
}
