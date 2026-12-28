export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export type PasswordStrengthLabel =
  | 'Muito fraca'
  | 'Fraca'
  | 'Média'
  | 'Forte'
  | 'Excelente';

export interface PasswordChecks {
  minLength: boolean;
  maxLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasDigit: boolean;
  hasSpecial: boolean;
  noSpaces: boolean;
  notCommonOrSequential: boolean;
  noPersonalData: boolean;
}

export interface PasswordValidationResult {
  valid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: PasswordStrengthLabel;
  error: string | null;
  motivos: string[];
  checks: PasswordChecks;
}

export interface PasswordPolicyContext {
  email?: string;
  cpf?: string;
  cnpj?: string;
}

const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '000000',
  '00000000',
  '11111111',
  'password',
  'password1',
  'password123',
  'qwerty',
  'qwerty123',
  'qwertyuiop',
  'abc123',
  'abc12345',
  'abcd1234',
  'admin123',
  'admin@123',
  'senha123',
  'senha@123',
  'mudar123',
  'trocar123',
  'varejista',
  'varejista123',
  'varejista@123',
  'teste123',
  'teste@123',
  'brasil123',
  '1234qwer',
  'q1w2e3r4',
  'a1b2c3d4',
]);

function hasSequentialOrRepeatedPattern(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) return true;

  // 4+ caracteres idênticos em sequência (ex: aaaa, 1111)
  if (/(.)\1{3,}/.test(password)) return true;

  // Sequências numéricas ou alfabéticas óbvias de 5+ caracteres (ex: 12345, 54321, abcde)
  const sequences = [
    '0123456789',
    '9876543210',
    'abcdefghijklmnopqrstuvwxyz',
    'zyxwvutsrqponmlkjihgfedcba',
    'qwertyuiopasdfghjklzxcvbnm',
  ];
  for (const seq of sequences) {
    for (let i = 0; i <= seq.length - 5; i++) {
      if (lower.includes(seq.slice(i, i + 5))) {
        return true;
      }
    }
  }
  return false;
}

function containsPersonalData(password: string, context?: PasswordPolicyContext): boolean {
  if (!context) return false;
  const lower = password.toLowerCase();
  const digitsOnly = password.replace(/\D/g, '');

  if (context.email) {
    const localPart = context.email.trim().toLowerCase().split('@')[0] || '';
    const cleanedLocal = localPart.replace(/[^a-z0-9]/g, '');
    if (localPart.length >= 4 && lower.includes(localPart)) {
      return true;
    }
    if (cleanedLocal.length >= 4 && lower.includes(cleanedLocal)) {
      return true;
    }
  }

  for (const rawDoc of [context.cpf, context.cnpj]) {
    if (!rawDoc) continue;
    const docDigits = rawDoc.replace(/\D/g, '');
    if (docDigits.length >= 6 && (digitsOnly.includes(docDigits) || password.includes(docDigits))) {
      return true;
    }
    // Verifica fatia contínua de 6+ dígitos do documento
    for (let i = 0; i <= docDigits.length - 6; i++) {
      const slice = docDigits.slice(i, i + 6);
      if (password.includes(slice)) {
        return true;
      }
    }
  }

  return false;
}

export function validateStrongPassword(
  password: string,
  context?: PasswordPolicyContext
): PasswordValidationResult {
  const safePassword = typeof password === 'string' ? password : '';

  const minLength = safePassword.length >= MIN_PASSWORD_LENGTH;
  const maxLength = safePassword.length <= MAX_PASSWORD_LENGTH;
  const hasUpper = /[A-Z]/.test(safePassword);
  const hasLower = /[a-z]/.test(safePassword);
  const hasDigit = /\d/.test(safePassword);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(safePassword);
  const noSpaces = safePassword.length > 0 && !/\s/.test(safePassword);
  const notCommonOrSequential =
    safePassword.length > 0 && !hasSequentialOrRepeatedPattern(safePassword);
  const noPersonalData = !containsPersonalData(safePassword, context);

  const checks: PasswordChecks = {
    minLength,
    maxLength,
    hasUpper,
    hasLower,
    hasDigit,
    hasSpecial,
    noSpaces,
    notCommonOrSequential,
    noPersonalData,
  };

  const motivos: string[] = [];
  if (!safePassword) {
    motivos.push('Nenhuma senha foi informada.');
  } else {
    if (!minLength) {
      const missingChars = MIN_PASSWORD_LENGTH - safePassword.length;
      motivos.push(
        `Comprimento insuficiente (${safePassword.length}/${MIN_PASSWORD_LENGTH} caracteres — faltam ${missingChars}).`
      );
    }
    if (!maxLength) {
      motivos.push(`A senha excede o limite máximo de ${MAX_PASSWORD_LENGTH} caracteres.`);
    }
    if (!noSpaces) {
      motivos.push('A senha contém espaços em branco (não permitido).');
    }
    if (!hasUpper) {
      motivos.push('Falta pelo menos 1 letra maiúscula (A-Z).');
    }
    if (!hasLower) {
      motivos.push('Falta pelo menos 1 letra minúscula (a-z).');
    }
    if (!hasDigit) {
      motivos.push('Falta pelo menos 1 número (0-9).');
    }
    if (!hasSpecial) {
      motivos.push('Falta pelo menos 1 caractere especial (ex: ! @ # $ % & * _ -).');
    }
    if (!notCommonOrSequential) {
      motivos.push(
        'Combinação muito comum, repetitiva ou sequencial detectada (ex: 12345678, qwerty, senha123, aaaa).'
      );
    }
    if (!noPersonalData) {
      motivos.push('A senha contém parte do seu e-mail, CPF ou CNPJ.');
    }
  }

  const error: string | null = motivos.length > 0 ? motivos[0] : null;

  let points = 0;
  if (minLength) points++;
  if (hasUpper && hasLower) points++;
  if (hasDigit) points++;
  if (hasSpecial) points++;
  if (safePassword.length >= 12 && notCommonOrSequential && noPersonalData) points++;

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (!safePassword) score = 0;
  else if (error && points <= 1) score = 1;
  else if (error) score = 2;
  else if (points >= 5) score = 4;
  else score = 3;

  const labelMap: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthLabel> = {
    0: 'Muito fraca',
    1: 'Fraca',
    2: 'Média',
    3: 'Forte',
    4: 'Excelente',
  };

  return {
    valid: motivos.length === 0,
    score,
    label: labelMap[score],
    error,
    motivos,
    checks,
  };
}
