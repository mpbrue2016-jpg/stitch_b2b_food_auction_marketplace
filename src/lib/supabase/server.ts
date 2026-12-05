import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient as createSupabaseJsClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import type { UserProfile } from '@/lib/types';
import { isSoleAdminCpf, isSoleAdminEmail, isSoleAdminIdentity, SOLE_ADMIN_CPF_FORMATTED } from '@/lib/auth-admin';
import { isConfiguredSupabaseEnv } from './config';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const isSupabaseServerConfigured = isConfiguredSupabaseEnv(supabaseUrl, supabaseAnonKey);

export function createServerSupabaseClient(): SupabaseClient {
  if (!isSupabaseServerConfigured) {
    throw new Error(
      'Supabase não configurado. Defina NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no ambiente.'
    );
  }

  const headerList = headers();
  const authHeader = headerList.get('authorization');

  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return createSupabaseJsClient(supabaseUrl, supabaseAnonKey, {
        global: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      });
    }
  }

  const cookieStore = cookies();
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called inside Server Component where mutating cookies is a no-op
        }
      },
    },
  });
}

export interface AuthSessionContext {
  supabase: SupabaseClient;
  user: User | null;
  profile: UserProfile | null;
  hasDbProfile?: boolean;
}

export function mapDbProfileToUserProfile(
  row: Record<string, unknown>,
  verifiedAuthEmail?: string | null
): UserProfile {
  const rawRole = (row.role as UserProfile['role']) || 'comprador';
  const email = String(row.email || verifiedAuthEmail || '');
  const hasCpfColumn = Object.prototype.hasOwnProperty.call(row, 'cpf');
  const rawCpf = row.cpf ? String(row.cpf) : undefined;
  const isDemo = Boolean(row.is_demo ?? false);

  // Restrição fixa: somente mpbrue2016@gmail.com + CPF 11567025854 (conta real) pode ter papel admin.
  // Se a migration da coluna cpf ainda estiver pendente no banco remoto (!hasCpfColumn),
  // valida pela identidade autenticada exclusiva sem degradar o titular único.
  const canUseAdminIdentityFallback =
    rawRole === 'admin' &&
    !isDemo &&
    isSoleAdminEmail(email) &&
    (!verifiedAuthEmail || isSoleAdminEmail(verifiedAuthEmail));

  const cpf =
    rawCpf || (canUseAdminIdentityFallback && (!hasCpfColumn || row.cpf == null) ? SOLE_ADMIN_CPF_FORMATTED : undefined);

  const soleAdminValid =
    hasCpfColumn && rawCpf
      ? isSoleAdminIdentity(email, rawCpf)
      : canUseAdminIdentityFallback;

  const safeRole: UserProfile['role'] =
    rawRole === 'admin' && !isDemo && soleAdminValid
      ? 'admin'
      : rawRole === 'admin'
      ? 'comprador'
      : rawRole;

  return {
    id: String(row.id),
    email,
    role: safeRole,
    tipoPessoa: (row.tipo_pessoa as UserProfile['tipoPessoa']) || (cpf && !row.cnpj ? 'PF' : 'PJ'),
    perfilComercial: (row.perfil_comercial as UserProfile['perfilComercial']) || undefined,
    isDemo,
    cnpj: row.cnpj ? String(row.cnpj) : '',
    cpf,
    razaoSocial: String(row.razao_social || ''),
    nomeFantasia: String(row.nome_fantasia || ''),
    inscricaoEstadual: row.inscricao_estadual ? String(row.inscricao_estadual) : undefined,
    telefone: row.telefone ? String(row.telefone) : undefined,
    endereco: {
      cidade: String(row.cidade || 'São Paulo'),
      uf: String(row.uf || 'SP'),
      cep: String(row.cep || ''),
      logradouro: String(row.logradouro || ''),
    },
    limiteCreditoEscrow: Number(row.limite_credito_escrow ?? 0),
    statusAprovacao: (row.status_aprovacao as UserProfile['statusAprovacao']) || 'em_analise',
    dataCadastro: String(row.created_at || new Date().toISOString()),
  };
}

export function buildSessionFallbackProfile(user: User): UserProfile {
  const meta = (user.user_metadata || {}) as Record<string, string | undefined>;
  const authEmail = user.email || '';
  const isSoleAdminAccount = isSoleAdminEmail(authEmail);

  const metaCpf = meta.cpf ? String(meta.cpf) : undefined;
  const safeCpf = isSoleAdminAccount
    ? SOLE_ADMIN_CPF_FORMATTED
    : metaCpf && !isSoleAdminCpf(metaCpf)
    ? metaCpf
    : undefined;

  const safeRole: UserProfile['role'] = isSoleAdminAccount
    ? 'admin'
    : meta.role === 'fornecedor'
    ? 'fornecedor'
    : 'comprador';

  const tipoPessoa: UserProfile['tipoPessoa'] = isSoleAdminAccount
    ? 'PF'
    : meta.tipo_pessoa === 'PF'
    ? 'PF'
    : 'PJ';

  return {
    id: user.id,
    email: authEmail,
    role: safeRole,
    tipoPessoa,
    perfilComercial: isSoleAdminAccount
      ? 'admin'
      : (meta.perfil_comercial as UserProfile['perfilComercial']) || safeRole,
    isDemo: false,
    cnpj: isSoleAdminAccount ? '' : meta.cnpj || '',
    cpf: safeCpf,
    razaoSocial: isSoleAdminAccount
      ? meta.razao_social || 'Administração Master Varejista Online'
      : meta.razao_social || 'Conta Oficial Varejista Online',
    nomeFantasia: isSoleAdminAccount
      ? meta.nome_fantasia || 'Admin Master'
      : meta.nome_fantasia || meta.razao_social || 'Conta Oficial',
    telefone: meta.telefone || undefined,
    endereco: {
      cidade: meta.cidade || 'São Paulo',
      uf: (meta.uf || 'SP').slice(0, 2).toUpperCase(),
      cep: meta.cep || '',
      logradouro: meta.logradouro || '',
    },
    limiteCreditoEscrow: 0,
    statusAprovacao: isSoleAdminAccount ? 'aprovado' : 'em_analise',
    dataCadastro: user.created_at || new Date().toISOString(),
  };
}

export async function getAuthenticatedUserAndProfile(): Promise<AuthSessionContext | null> {
  if (!isSupabaseServerConfigured) {
    return null;
  }

  const supabase = createServerSupabaseClient();
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return { supabase, user: null, profile: null };
    }

    const { data: profileRow } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    return {
      supabase,
      user,
      hasDbProfile: Boolean(profileRow),
      profile: profileRow
        ? mapDbProfileToUserProfile(profileRow as Record<string, unknown>, user.email)
        : buildSessionFallbackProfile(user),
    };
  } catch (err) {
    console.error('Erro de rede ao validar sessão no Supabase:', err);
    return { supabase, user: null, profile: null, hasDbProfile: false };
  }
}
