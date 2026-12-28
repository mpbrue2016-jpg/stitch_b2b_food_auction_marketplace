'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { resolveClientSupabase } from '@/lib/supabase';
import { formatCnpj, formatCpf, isValidCnpjDigits, isValidCpfDigits, validateDocumentInput } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';

type LoginTab = 'comprador' | 'fornecedor' | 'anunciante' | 'admin';

export default function LoginPage() {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const { setEnvMode } = useEnvironment();
  const [role, setRole] = useState<LoginTab>('comprador');
  const [docInput, setDocInput] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [exclusivePassword, setExclusivePassword] = useState('');
  const [exclusiveKeyRequired, setExclusiveKeyRequired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab') || params.get('perfil') || params.get('role');
      if (tab === 'admin' || tab === 'fornecedor' || tab === 'comprador' || tab === 'anunciante') {
        setRole(tab);
      }
    }

    let active = true;
    fetch('/api/auth/admin-login', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && typeof data?.exclusiveKeyRequired === 'boolean') {
          setExclusiveKeyRequired(data.exclusiveKeyRequired);
        }
      })
      .catch(() => {
        // Ignora erro transitório de verificação de política do servidor
      });
    return () => {
      active = false;
    };
  }, []);

  const redirectAfterLogin = (
    actualRole: 'comprador' | 'fornecedor' | 'admin',
    perfilComercial?: string | null
  ) => {
    setEnvMode('original');
    const redirectParam =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('redirect')
        : null;

    if (redirectParam && redirectParam.startsWith('/')) {
      router.push(redirectParam);
    } else if (actualRole === 'admin') {
      router.push('/painel/admin?env=original');
    } else if (perfilComercial === 'anunciante' || role === 'anunciante') {
      router.push('/painel/fornecedor?env=original#anuncios-pagos');
    } else if (actualRole === 'fornecedor') {
      router.push('/painel/fornecedor?env=original');
    } else {
      router.push('/painel/comprador?env=original');
    }
    router.refresh();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const { configured: runtimeConfigured, client: runtimeSupabase } =
      await resolveClientSupabase();

    if (role === 'admin') {
      const cleanCpf = cpf.replace(/\D/g, '');
      if (!isValidCpfDigits(cleanCpf)) {
        setAuthError(
          'CPF do Administrador inválido. Informe os 11 dígitos válidos (000.000.000-00).'
        );
        return;
      }

      if (exclusiveKeyRequired && !exclusivePassword.trim()) {
        setAuthError('Informe a senha exclusiva de cofre administrativo.');
        return;
      }

      setLoading(true);
      try {
        const res = await fetch('/api/auth/admin-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cpf,
            email,
            password,
            exclusivePassword,
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setAuthError(
            data?.error || 'Não foi possível validar as credenciais exclusivas do Administrador.'
          );
          setLoading(false);
          return;
        }

        if (data?.session?.access_token && data?.session?.refresh_token && runtimeConfigured) {
          await runtimeSupabase.auth.setSession({
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
          });
        }

        await refreshProfile();
        redirectAfterLogin('admin');
      } catch {
        setAuthError('Falha de conexão ao autenticar Administrador Master.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!runtimeConfigured) {
      setAuthError(
        'Serviço de autenticação não configurado no servidor. Verifique as variáveis de ambiente do Supabase no painel de hospedagem.'
      );
      return;
    }

    const cleanDoc = docInput.replace(/\D/g, '');
    if (cleanDoc.length === 11) {
      if (!isValidCpfDigits(cleanDoc)) {
        setAuthError('CPF inválido. Verifique os 11 dígitos informados.');
        return;
      }
    } else if (cleanDoc.length === 14) {
      if (!isValidCnpjDigits(cleanDoc)) {
        setAuthError('CNPJ inválido. Verifique os 14 dígitos da empresa.');
        return;
      }
    } else {
      setAuthError('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.');
      return;
    }

    setLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const { error } = await runtimeSupabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error) {
        const lower = (error.message || '').toLowerCase();
        if (lower.includes('invalid login credentials')) {
          setAuthError(
            'E-mail ou senha incorretos no Supabase Auth, ou esta conta ainda não foi cadastrada. Confira os dados, clique em "Cadastrar agora" ou use "Esqueceu a senha?".'
          );
        } else if (lower.includes('email not confirmed')) {
          setAuthError(
            'Seu e-mail ainda aguarda confirmação no Supabase Auth. Confirme o link enviado na caixa de entrada antes de entrar.'
          );
        } else {
          setAuthError(error.message || 'Credenciais inválidas. Verifique e-mail e senha.');
        }
        setLoading(false);
        return;
      }

      const perfilRes = await fetch('/api/auth/perfil', { cache: 'no-store' });
      const perfilData = await perfilRes.json().catch(() => null);
      const dbProfile = perfilData?.profile;

      if (!perfilRes.ok || !dbProfile) {
        await runtimeSupabase.auth.signOut();
        setAuthError(
          'Perfil não localizado no banco de dados. Contate o suporte ou conclua seu cadastro.'
        );
        setLoading(false);
        return;
      }

      if (dbProfile.statusAprovacao === 'suspenso' || dbProfile.statusAprovacao === 'rejeitado') {
        await runtimeSupabase.auth.signOut();
        setAuthError(
          dbProfile.statusAprovacao === 'suspenso'
            ? 'Esta conta foi suspensa pela Administração Master. Entre em contato com o suporte para regularização.'
            : 'Esta conta foi bloqueada pela auditoria de compliance.'
        );
        setLoading(false);
        return;
      }

      const actualRole = dbProfile.role as 'comprador' | 'fornecedor' | 'admin';
      if (actualRole === 'admin') {
        if (cleanDoc.length === 11 && !exclusiveKeyRequired) {
          const adminRes = await fetch('/api/auth/admin-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              cpf: cleanDoc,
              email: normalizedEmail,
              password,
            }),
          });
          const adminData = await adminRes.json().catch(() => null);
          if (adminRes.ok) {
            if (adminData?.session?.access_token && adminData?.session?.refresh_token) {
              await runtimeSupabase.auth.setSession({
                access_token: adminData.session.access_token,
                refresh_token: adminData.session.refresh_token,
              });
            }
            await refreshProfile();
            redirectAfterLogin('admin');
            return;
          }
          await runtimeSupabase.auth.signOut();
          setRole('admin');
          setCpf(formatCpf(cleanDoc));
          setAuthError(
            adminData?.error ||
              'Conta administrativa detectada. Confira o CPF e o e-mail na aba Admin Master.'
          );
          setLoading(false);
          return;
        }

        await runtimeSupabase.auth.signOut();
        setRole('admin');
        if (cleanDoc.length === 11) {
          setCpf(formatCpf(cleanDoc));
        }
        setAuthError(
          'Conta administrativa detectada. Confirme seu CPF e informe a Chave Exclusiva na aba Admin Master.'
        );
        setLoading(false);
        return;
      }

      const dbCnpj = String(dbProfile.cnpj || '').replace(/\D/g, '');
      const dbCpf = String(dbProfile.cpf || '').replace(/\D/g, '');
      if (
        cleanDoc.length === 14 &&
        dbCnpj &&
        !String(dbProfile.cnpj).startsWith('PEND-') &&
        !String(dbProfile.cnpj).startsWith('PF-') &&
        dbCnpj !== cleanDoc
      ) {
        await runtimeSupabase.auth.signOut();
        setAuthError('O CNPJ informado não corresponde ao titular desta conta.');
        setLoading(false);
        return;
      }
      if (cleanDoc.length === 11) {
        const cpfMatches =
          (dbCpf && dbCpf === cleanDoc) ||
          (!dbCpf && dbCnpj && dbCnpj === cleanDoc);
        if ((dbCpf || (dbCnpj && dbCnpj.length === 11)) && !cpfMatches) {
          await runtimeSupabase.auth.signOut();
          setAuthError('O CPF informado não corresponde ao titular desta conta.');
          setLoading(false);
          return;
        }
      }

      await refreshProfile();
      redirectAfterLogin(actualRole, dbProfile.perfilComercial);
    } catch {
      setAuthError('Falha de conexão ao autenticar no servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-surface-container-lowest p-8 rounded-2xl shadow-xl border border-outline-variant/30 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex w-12 h-12 rounded-xl bg-primary items-center justify-center text-on-primary font-extrabold text-xl shadow-sm">
            VO
          </div>
          <h1 className="text-2xl font-extrabold text-on-surface">
            {role === 'admin'
              ? 'Acesso Admin Master'
              : role === 'anunciante'
              ? 'Acesso do Anunciante • Produtos & Serviços'
              : 'Acesso Oficial • Ambiente Original'}
          </h1>
          <p className="text-xs text-on-surface-variant">
            {role === 'admin'
              ? 'Acesso exclusivo restrito ao Administrador Master autorizado (e-mail e CPF fixos, sem CNPJ)'
              : role === 'anunciante'
              ? 'Entre com seu CPF ou CNPJ de Anunciante para gerenciar seus anúncios pagos e planos PIX no Marketplace'
              : 'Entre com seu CPF ou CNPJ cadastrado para acessar seu ambiente real'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-surface-container-low p-1 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setRole('comprador');
              setAuthError(null);
            }}
            className={`py-2 px-1.5 rounded-lg text-xs font-bold transition-all ${
              role === 'comprador'
                ? 'bg-surface-container-lowest text-primary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Comprador
          </button>
          <button
            type="button"
            onClick={() => {
              setRole('fornecedor');
              setAuthError(null);
            }}
            className={`py-2 px-1.5 rounded-lg text-xs font-bold transition-all ${
              role === 'fornecedor'
                ? 'bg-surface-container-lowest text-secondary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Fornecedor
          </button>
          <button
            type="button"
            onClick={() => {
              setRole('anunciante');
              setAuthError(null);
            }}
            className={`py-2 px-1.5 rounded-lg text-xs font-bold transition-all ${
              role === 'anunciante'
                ? 'bg-amber-500 text-white shadow-sm'
                : 'text-amber-800 hover:bg-amber-50'
            }`}
          >
            Anunciante
          </button>
          <button
            type="button"
            onClick={() => {
              setRole('admin');
              setAuthError(null);
            }}
            className={`py-2 px-1.5 rounded-lg text-xs font-bold transition-all ${
              role === 'admin'
                ? 'bg-surface-container-lowest text-tertiary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Admin Master
          </button>
        </div>

        <form onSubmit={handleLogin} className="space-y-4 text-xs">
          {role === 'admin' ? (
            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">
                CPF do Administrador (sem CNPJ):
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={14}
                placeholder="000.000.000-00"
                value={cpf}
                onChange={(e) => {
                  setCpf(formatCpf(e.target.value));
                  setAuthError(null);
                }}
                className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-tertiary text-sm font-mono"
                required
              />
              {cpf.replace(/\D/g, '').length > 0 && (() => {
                const check = validateDocumentInput(cpf, 'cpf');
                return (
                  <p
                    className={`mt-1 text-[11px] font-semibold ${
                      check.kind === 'incomplete'
                        ? 'text-on-surface-variant'
                        : check.valid
                        ? 'text-secondary'
                        : 'text-error'
                    }`}
                  >
                    {check.message}
                  </p>
                );
              })()}
            </div>
          ) : (
            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">
                CPF ou CNPJ Cadastrado:
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={18}
                placeholder="000.000.000-00 ou 00.000.000/0001-00"
                value={docInput}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '');
                  setDocInput(digits.length > 11 ? formatCnpj(digits) : formatCpf(digits));
                  setAuthError(null);
                }}
                className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary text-sm font-mono"
                required
              />
              {docInput.replace(/\D/g, '').length > 0 && (() => {
                const check = validateDocumentInput(docInput, 'auto');
                return (
                  <p
                    className={`mt-1 text-[11px] font-semibold ${
                      check.kind === 'incomplete'
                        ? 'text-on-surface-variant'
                        : check.valid
                        ? 'text-secondary'
                        : 'text-error'
                    }`}
                  >
                    {check.message}
                  </p>
                );
              })()}
            </div>
          )}

          <div>
            <label className="block font-bold text-on-surface uppercase mb-1">
              {role === 'admin' ? 'E-mail do Administrador:' : 'E-mail de Acesso:'}
            </label>
            <input
              type="email"
              placeholder={
                role === 'admin'
                  ? 'mpbrue2016@gmail.com'
                  : 'contato@suaempresa.com.br'
              }
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary text-sm"
              required
            />
          </div>

          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="font-bold text-on-surface uppercase">
                {role === 'admin' ? 'Senha Exclusiva do Administrador:' : 'Senha de Acesso:'}
              </label>
              <Link href="/recuperar-senha" className="text-primary hover:underline font-semibold">
                Esqueceu a senha?
              </Link>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-surface-container-low px-3 py-2.5 pr-11 rounded-xl border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface p-1"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                <span className="material-symbols-outlined text-[18px]">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          {role === 'admin' && exclusiveKeyRequired && (
            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">
                Chave Exclusiva de Cofre Admin:
              </label>
              <input
                type="password"
                placeholder="Senha mestra exclusiva do servidor"
                value={exclusivePassword}
                onChange={(e) => setExclusivePassword(e.target.value)}
                className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-tertiary text-sm"
                required
              />
            </div>
          )}

          {authError && (
            <div className="p-2.5 bg-error-container text-on-error-container rounded-xl text-xs font-bold">
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className={`w-full py-3 rounded-xl font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 text-white ${
              role === 'admin'
                ? 'bg-tertiary hover:opacity-90'
                : 'bg-primary hover:bg-primary-container'
            }`}
          >
            {loading ? (
              <span>Validando credenciais...</span>
            ) : (
              <>
                <span className="material-symbols-outlined text-[18px]">
                  {role === 'admin' ? 'shield_person' : 'login'}
                </span>
                <span>
                  {role === 'admin'
                    ? 'Entrar como Admin Master'
                    : role === 'anunciante'
                    ? 'Entrar como Anunciante Pago'
                    : 'Entrar no Ambiente Original'}
                </span>
              </>
            )}
          </button>
        </form>

        <div className="pt-4 border-t border-surface-container text-center text-xs text-on-surface-variant space-y-2">
          {role === 'admin' ? (
            <span>
              Acesso administrativo restrito via CPF e senha exclusiva (sem vínculo de CNPJ)
            </span>
          ) : (
            <>
              <div>
                <span>Ainda não possui conta oficial? </span>
                <Link
                  href={`/cadastro?perfil=${role}`}
                  className="text-primary font-bold hover:underline"
                >
                  {role === 'anunciante'
                    ? 'Cadastrar como Anunciante agora'
                    : 'Cadastrar agora gratuitamente'}
                </Link>
              </div>
              <div>
                <Link href="/" className="text-amber-700 font-bold hover:underline">
                  Explorar Ambiente Modelo sem cadastro →
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
