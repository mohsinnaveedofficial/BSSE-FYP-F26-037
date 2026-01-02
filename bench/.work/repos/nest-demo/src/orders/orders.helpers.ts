export function isTerminalOrderStatus(status: string): boolean {
  return status === 'delivered' || status === 'cancelled';
}

export const TERMINAL_STATUSES = ['delivered', 'cancelled'] as const;
