function formatCpfDigits(digits: string): string {
  if (digits.length !== 11) return digits;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

function getServerAdminEmail(): string {
  if (typeof window !== 'undefined') return '';
  return (process.env.ADMIN_MASTER_EMAIL || 'mpbrue2016@gmail.com').trim().toLowerCase();
}

function getServerAdminCpfDigits(): string {
  if (typeof window !== 'undefined') return '';
  return (process.env.ADMIN_MASTER_CPF || '11567025854').replace(/\D/g, '');
}

export const SOLE_ADMIN_EMAIL = getServerAdminEmail();
export const SOLE_ADMIN_CPF_DIGITS = getServerAdminCpfDigits();
export const SOLE_ADMIN_CPF_FORMATTED = formatCpfDigits(SOLE_ADMIN_CPF_DIGITS);

export function normalizeAdminEmail(email?: string | null): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function normalizeAdminCpfDigits(cpf?: string | null): string {
  return typeof cpf === 'string' ? cpf.replace(/\D/g, '') : '';
}

export function isSoleAdminEmail(email?: string | null): boolean {
  const configured = getServerAdminEmail();
  if (!configured) return false;
  return normalizeAdminEmail(email) === configured;
}

export function isSoleAdminCpf(cpf?: string | null): boolean {
  const configured = getServerAdminCpfDigits();
  if (!configured) return false;
  return normalizeAdminCpfDigits(cpf) === configured;
}

export function isSoleAdminIdentity(email?: string | null, cpf?: string | null): boolean {
  return isSoleAdminEmail(email) && isSoleAdminCpf(cpf);
}

export function isAuthorizedAdminProfile(
  profile?: {
    role?: string | null;
    email?: string | null;
    cpf?: string | null;
    isDemo?: boolean | null;
    is_demo?: boolean | null;
  } | null
): boolean {
  if (!profile) return false;
  if (profile.role !== 'admin') return false;
  if (profile.isDemo || profile.is_demo) return false;
  // No browser, confiamos no papel 'admin' vindo do servidor autenticado sem expor CPF/e-mail no bundle
  if (typeof window !== 'undefined') return true;
  return isSoleAdminIdentity(profile.email, profile.cpf);
}

export function assertSoleAdminAuthRequest(input: {
  email?: string | null;
  cpf?: string | null;
}):
  | {
    ok: true;
    email: string;
    cpfDigits: string;
    cpfFormatted: string;
  }
  | {
    ok: false;
    error: string;
  } {
  const email = normalizeAdminEmail(input.email);
  const cpfDigits = normalizeAdminCpfDigits(input.cpf);
  const configuredEmail = getServerAdminEmail();
  const configuredCpf = getServerAdminCpfDigits();

  if (!configuredEmail || !configuredCpf || email !== configuredEmail || cpfDigits !== configuredCpf) {
    return {
      ok: false,
      error:
        'Acesso administrativo bloqueado: apenas o e-mail e o CPF autorizados do Administrador Master podem acessar este perfil.',
    };
  }

  return {
    ok: true,
    email: configuredEmail,
    cpfDigits: configuredCpf,
    cpfFormatted: formatCpfDigits(configuredCpf),
  };
}
