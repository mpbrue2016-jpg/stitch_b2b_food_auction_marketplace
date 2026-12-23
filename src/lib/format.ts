export function formatCnpj(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function formatPhoneBr(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatCpf(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function isValidCnpjDigits(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const calcDigit = (base: string, weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(base[i]) * weights[i];
    }
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calcDigit(digits.slice(0, 12), w1);
  if (d1 !== Number(digits[12])) return false;

  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d2 = calcDigit(digits.slice(0, 13), w2);
  return d2 === Number(digits[13]);
}

export function isValidCpfDigits(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  const calcDigit = (sliceLen: number) => {
    let sum = 0;
    for (let i = 0; i < sliceLen; i++) {
      sum += Number(digits[i]) * (sliceLen + 1 - i);
    }
    const rem = (sum * 10) % 11;
    return rem >= 10 ? 0 : rem;
  };

  if (calcDigit(9) !== Number(digits[9])) return false;
  return calcDigit(10) === Number(digits[10]);
}

export interface DocumentValidationResult {
  kind: 'cpf' | 'cnpj' | 'incomplete';
  digits: string;
  formatted: string;
  valid: boolean;
  message: string;
}

export function validateDocumentInput(
  raw: string,
  expected: 'cpf' | 'cnpj' | 'auto' = 'auto'
): DocumentValidationResult {
  const digits = raw.replace(/\D/g, '');

  if (expected === 'cpf') {
    if (digits.length === 0) {
      return { kind: 'incomplete', digits, formatted: '', valid: false, message: '' };
    }
    if (digits.length < 11) {
      return {
        kind: 'incomplete',
        digits,
        formatted: formatCpf(digits),
        valid: false,
        message: `Faltam ${11 - digits.length} dígito(s) para completar o CPF.`,
      };
    }
    const valid = isValidCpfDigits(digits.slice(0, 11));
    return {
      kind: 'cpf',
      digits: digits.slice(0, 11),
      formatted: formatCpf(digits),
      valid,
      message: valid
        ? 'CPF válido (dígitos verificadores conferem).'
        : 'CPF inválido. Confira os 11 dígitos digitados.',
    };
  }

  if (expected === 'cnpj') {
    if (digits.length === 0) {
      return { kind: 'incomplete', digits, formatted: '', valid: false, message: '' };
    }
    if (digits.length < 14) {
      return {
        kind: 'incomplete',
        digits,
        formatted: formatCnpj(digits),
        valid: false,
        message: `Faltam ${14 - digits.length} dígito(s) para completar o CNPJ.`,
      };
    }
    const valid = isValidCnpjDigits(digits.slice(0, 14));
    return {
      kind: 'cnpj',
      digits: digits.slice(0, 14),
      formatted: formatCnpj(digits),
      valid,
      message: valid
        ? 'CNPJ válido (dígitos verificadores conferem).'
        : 'CNPJ inválido. Confira os 14 dígitos digitados.',
    };
  }

  // Modo automático (CPF 11 dígitos ou CNPJ 14 dígitos)
  if (digits.length === 0) {
    return { kind: 'incomplete', digits, formatted: '', valid: false, message: '' };
  }
  if (digits.length < 11) {
    return {
      kind: 'incomplete',
      digits,
      formatted: formatCpf(digits),
      valid: false,
      message: 'Informe 11 dígitos para CPF ou 14 dígitos para CNPJ.',
    };
  }
  if (digits.length === 11) {
    const valid = isValidCpfDigits(digits);
    return {
      kind: 'cpf',
      digits,
      formatted: formatCpf(digits),
      valid,
      message: valid
        ? 'CPF válido (11 dígitos verificados).'
        : 'CPF inválido. Verifique os dígitos ou continue digitando para CNPJ (14 dígitos).',
    };
  }
  if (digits.length < 14) {
    return {
      kind: 'incomplete',
      digits,
      formatted: formatCnpj(digits),
      valid: false,
      message: `Faltam ${14 - digits.length} dígito(s) para completar o CNPJ.`,
    };
  }
  const valid = isValidCnpjDigits(digits.slice(0, 14));
  return {
    kind: 'cnpj',
    digits: digits.slice(0, 14),
    formatted: formatCnpj(digits),
    valid,
    message: valid
      ? 'CNPJ válido (14 dígitos verificados).'
      : 'CNPJ inválido. Confira os 14 dígitos da empresa.',
  };
}
