export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export const USERS: User[] = [
  { id: 'u1', name: 'Alice Smith', email: 'alice@example.com', createdAt: '2026-01-01T00:00:00Z' },
  { id: 'u2', name: 'Bob Jones',  email: 'bob@example.com',   createdAt: '2026-01-05T00:00:00Z' },
  { id: 'u3', name: 'Carol Wu',   email: 'carol@example.com', createdAt: '2026-02-10T00:00:00Z' },
  { id: 'u4', name: 'Dan Kim',    email: 'dan@example.com',   createdAt: '2026-03-15T00:00:00Z' },
];

// Seeded in-memory users for deterministic demo responses.
