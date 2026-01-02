export function isTerminalOrderStatus(status: string): boolean {
  return status === 'delivered' || status === 'cancelled';
}
