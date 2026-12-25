import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isAuthorizedAdminProfile, isSoleAdminEmail, SOLE_ADMIN_CPF_FORMATTED } from '@/lib/auth-admin';
import { resolveSupabasePublicEnv } from '@/lib/supabase/config';

const STRICT_ADMIN_PREFIXES = ['/painel/admin'];
const DEMO_EXPLORABLE_PREFIXES = [
  '/painel/comprador',
  '/painel/fornecedor',
  '/painel/comissoes',
  '/checkout',
  '/pedidos',
  '/produtos',
  '/perfil',
  '/notificacoes',
  '/carteira',
  '/relatorios',
];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const { url: supabaseUrl, anonKey: supabaseAnonKey, configured: isSupabaseReady } =
    resolveSupabasePublicEnv();
  const pathname = request.nextUrl.pathname;
  const envParam = request.nextUrl.searchParams.get('env');

  const isStrictAdmin = STRICT_ADMIN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const isDemoExplorable = DEMO_EXPLORABLE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const isProtected = isStrictAdmin || isDemoExplorable;

  if (!isSupabaseReady) {
    if (
      (isStrictAdmin && envParam !== 'modelo') ||
      (isDemoExplorable && envParam === 'original')
    ) {
      const loginUrl = new URL('/login', request.url);
      if (isStrictAdmin) loginUrl.searchParams.set('tab', 'admin');
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
    return response;
  }

  const supabase = createServerClient(supabaseUrl!, supabaseAnonKey!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  let user: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null = null;
  try {
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    user = authUser
      ? {
        id: authUser.id,
        email: authUser.email,
        user_metadata: (authUser.user_metadata || {}) as Record<string, unknown>,
      }
      : null;
  } catch {
    user = null;
  }

  if (!isProtected) {
    return response;
  }

  if (!user) {
    // Visitante pode explorar fluxos em Ambiente Modelo sem login, inclusive Painel Admin quando ?env=modelo
    if (envParam === 'modelo' || (isDemoExplorable && envParam !== 'original')) {
      return response;
    }
    const loginUrl = new URL('/login', request.url);
    if (isStrictAdmin) {
      loginUrl.searchParams.set('tab', 'admin');
    }
    loginUrl.searchParams.set('redirect', pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  let role = 'comprador';
  try {
    let profileRes = await supabase
      .from('profiles')
      .select('role, status_aprovacao, email, cpf, is_demo')
      .eq('id', user.id)
      .maybeSingle();

    if (profileRes.error && profileRes.error.code === '42703') {
      const legacyRes = await supabase
        .from('profiles')
        .select('role, status_aprovacao, email')
        .eq('id', user.id)
        .maybeSingle();
      profileRes = {
        ...legacyRes,
        data: legacyRes.data
          ? {
            ...legacyRes.data,
            cpf: null,
            is_demo: false,
          }
          : null,
      } as typeof profileRes;
    }

    const profile = profileRes.data;
    if (profile?.role) {
      const rawRole = String(profile.role);
      if (rawRole === 'admin') {
        const effectiveEmail = String(profile.email || user.email || '');
        const effectiveCpf = profile.cpf
          ? String(profile.cpf)
          : isSoleAdminEmail(effectiveEmail)
            ? SOLE_ADMIN_CPF_FORMATTED
            : null;
        role = isAuthorizedAdminProfile({
          role: rawRole,
          email: effectiveEmail,
          cpf: effectiveCpf,
          is_demo: Boolean(profile.is_demo),
        })
          ? 'admin'
          : 'comprador';
      } else {
        role = rawRole;
      }
    } else if (!profile && isSoleAdminEmail(user.email || '')) {
      role = 'admin';
    } else if (!profile && user.user_metadata?.role === 'fornecedor') {
      role = 'fornecedor';
    }
  } catch {
    role = 'comprador';
  }

  // Se o usuário logado pediu explícito ?env=modelo nas telas exploráveis (ou Painel Admin em demonstração), permite visualização didática
  if (envParam === 'modelo' && (isDemoExplorable || isStrictAdmin)) {
    return response;
  }

  // Painel Admin Master real é sempre restrito à role admin
  if (isStrictAdmin && role !== 'admin') {
    const target = role === 'fornecedor' ? '/painel/fornecedor' : '/painel/comprador';
    return NextResponse.redirect(new URL(target, request.url));
  }

  if (pathname.startsWith('/painel/comissoes') && role !== 'admin' && envParam !== 'modelo') {
    const target = role === 'fornecedor' ? '/painel/fornecedor' : '/painel/comprador';
    return NextResponse.redirect(new URL(target, request.url));
  }

  if (
    (pathname.startsWith('/painel/fornecedor') || pathname.startsWith('/produtos')) &&
    role !== 'fornecedor' &&
    role !== 'admin'
  ) {
    return NextResponse.redirect(new URL('/painel/comprador', request.url));
  }

  if (pathname.startsWith('/painel/comprador') && role === 'fornecedor') {
    return NextResponse.redirect(new URL('/painel/fornecedor', request.url));
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
