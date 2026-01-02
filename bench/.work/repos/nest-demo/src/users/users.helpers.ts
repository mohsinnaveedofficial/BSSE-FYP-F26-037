export function getEmailDomain(email: string): string {
  return email.split('@')[1] ?? '';
}

export const DEFAULT_DOMAIN = 'example.com';
