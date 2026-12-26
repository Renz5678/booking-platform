export const PASSWORD_RULES_TEXT =
  "Use at least 8 characters, including uppercase, lowercase, and a number.";

export function validatePasswordStrength(password: string): string | null {
  if (
    password.length < 8 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/\d/.test(password)
  ) {
    return PASSWORD_RULES_TEXT;
  }
  return null;
}
