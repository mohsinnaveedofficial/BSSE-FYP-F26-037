import { USERS } from '../users/users.data';

export interface Order {
  id: string;
  userId: string;
  items: { sku: string; qty: number; unitPrice: number }[];
  status: 'pending' | 'shipped' | 'delivered' | 'cancelled';
  total: number;
  createdAt: string;
  // Intentional nullable field — used by the deliberate bug
  metadata: { notes: string } | null;
}

export const ORDERS: Order[] = [
  {
    id: 'o1',
    userId: 'u1',
    items: [{ sku: 'SKU-A', qty: 2, unitPrice: 29.99 }],
    status: 'delivered',
    total: 59.98,
    createdAt: '2026-04-01T10:00:00Z',
    metadata: { notes: 'Leave at door' },
  },
  {
    id: 'o2',
    userId: 'u2',
    items: [
      { sku: 'SKU-B', qty: 1, unitPrice: 149.00 },
      { sku: 'SKU-C', qty: 3, unitPrice: 9.99 },
    ],
    status: 'shipped',
    total: 178.97,
    createdAt: '2026-04-15T14:30:00Z',
    metadata: null,          // ← this order has no metadata on purpose
  },
  {
    id: 'o3',
    userId: 'u1',
    items: [{ sku: 'SKU-D', qty: 5, unitPrice: 4.50 }],
    status: 'pending',
    total: 22.50,
    createdAt: '2026-05-01T08:00:00Z',
    metadata: { notes: 'Gift wrap' },
  },
  {
    id: 'o4',
    userId: 'u3',
    items: [{ sku: 'SKU-E', qty: 1, unitPrice: 999.00 }],
    status: 'cancelled',
    total: 999.00,
    createdAt: '2026-05-20T09:15:00Z',
    metadata: null,
  },
];

export function getOrderWithUser(orderId: string) {
  const order = ORDERS.find((o) => o.id === orderId);
  if (!order) return null;
  const user = USERS.find((u) => u.id === order.userId) ?? null;
  return { ...order, user };
}

// Orders o2 and o4 intentionally omit metadata for null-safety testing.
