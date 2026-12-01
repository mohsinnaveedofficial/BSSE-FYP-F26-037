export const passwordRules = [
  ["At least 10 characters", (password) => password.length >= 10],
  ["One uppercase letter", (password) => /[A-Z]/.test(password)],
  ["One lowercase letter", (password) => /[a-z]/.test(password)],
  ["One number", (password) => /\d/.test(password)],
  ["One symbol (!@#$...)", (password) => /[^A-Za-z0-9]/.test(password)],
];

export function getPasswordScore(password) {
  return passwordRules.reduce((score, [, test]) => score + Number(test(password)), 0);
}
