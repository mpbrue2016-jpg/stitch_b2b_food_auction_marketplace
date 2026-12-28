import type { PerfilComercial, TipoPessoa } from '@/lib/types';

export const CADASTRO_DRAFT_STORAGE_KEY = 'varejista_cadastro_draft_v1';

export interface CadastroDraftState {
  perfilComercial: PerfilComercial;
  tipoPessoa: TipoPessoa;
  rolePreferida: 'comprador' | 'fornecedor';
  cpf: string;
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnae: string;
  email: string;
  telefone: string;
  cidade: string;
  uf: string;
  cnpjVerified: boolean;
  situacaoReceita: string | null;
  aceitouTermos: boolean;
  termosValidado: boolean;
  termosValidadoEm: string | null;
  privacidadeValidada: boolean;
  privacidadeValidadaEm: string | null;
  updatedAt: string;
}

export function createEmptyCadastroDraft(): CadastroDraftState {
  return {
    perfilComercial: 'comprador',
    tipoPessoa: 'PJ',
    rolePreferida: 'comprador',
    cpf: '',
    cnpj: '',
    razaoSocial: '',
    nomeFantasia: '',
    cnae: '',
    email: '',
    telefone: '',
    cidade: 'São Paulo',
    uf: 'SP',
    cnpjVerified: false,
    situacaoReceita: null,
    aceitouTermos: false,
    termosValidado: false,
    termosValidadoEm: null,
    privacidadeValidada: false,
    privacidadeValidadaEm: null,
    updatedAt: '',
  };
}

export function hasSubstantialDraftData(draft: Partial<CadastroDraftState> | null | undefined): boolean {
  if (!draft) return false;
  return Boolean(
    draft.cpf?.trim() ||
      draft.cnpj?.trim() ||
      draft.razaoSocial?.trim() ||
      draft.nomeFantasia?.trim() ||
      draft.email?.trim() ||
      draft.telefone?.trim() ||
      draft.termosValidado ||
      draft.privacidadeValidada
  );
}

export function readCadastroDraft(): CadastroDraftState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CADASTRO_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CadastroDraftState>;
    const defaults = createEmptyCadastroDraft();
    return {
      ...defaults,
      ...parsed,
      tipoPessoa: parsed.tipoPessoa === 'PF' ? 'PF' : 'PJ',
      rolePreferida: parsed.rolePreferida === 'fornecedor' ? 'fornecedor' : 'comprador',
      cnpjVerified: Boolean(parsed.cnpjVerified),
      aceitouTermos: Boolean(parsed.aceitouTermos),
      termosValidado: Boolean(parsed.termosValidado),
      privacidadeValidada: Boolean(parsed.privacidadeValidada),
    };
  } catch {
    return null;
  }
}

export function writeCadastroDraft(partial: Partial<CadastroDraftState>): CadastroDraftState | null {
  if (typeof window === 'undefined') return null;
  try {
    const current = readCadastroDraft() ?? createEmptyCadastroDraft();
    const next: CadastroDraftState = {
      ...current,
      ...partial,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(CADASTRO_DRAFT_STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

export function markLegalDocumentValidated(
  documentType: 'termos' | 'privacidade'
): CadastroDraftState | null {
  const current = readCadastroDraft() ?? createEmptyCadastroDraft();
  const nowIso = new Date().toISOString();
  const nextTermos = documentType === 'termos' ? true : current.termosValidado;
  const nextPrivacidade =
    documentType === 'privacidade' ? true : current.privacidadeValidada;

  return writeCadastroDraft({
    termosValidado: nextTermos,
    termosValidadoEm: documentType === 'termos' ? nowIso : current.termosValidadoEm,
    privacidadeValidada: nextPrivacidade,
    privacidadeValidadaEm:
      documentType === 'privacidade' ? nowIso : current.privacidadeValidadaEm,
    aceitouTermos: nextTermos && nextPrivacidade ? true : current.aceitouTermos,
  });
}

export function clearCadastroDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CADASTRO_DRAFT_STORAGE_KEY);
  } catch {
    // Ignora falha de storage privado
  }
}
