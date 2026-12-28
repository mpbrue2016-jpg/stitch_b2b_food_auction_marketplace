'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { CompanyProfileAndKycCard } from '@/components/AccountGovernanceSection';
import { PasswordStrengthMeter } from '@/components/PasswordStrengthMeter';
import { validateStrongPassword } from '@/lib/password-policy';
import { resolveClientSupabase } from '@/lib/supabase';

export default function PerfilPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const { isDemoMode } = useEnvironment();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPass, setUpdatingPass] = useState(false);
  const [passMessage, setPassMessage] = useState<string | null>(null);
  const [passError, setPassError] = useState<string | null>(null);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMessage(null);
    setPassError(null);

    const passwordCheck = validateStrongPassword(newPassword, {
      email: profile?.email,
      cpf: profile?.cpf,
      cnpj: profile?.cnpj,
    });
    if (!passwordCheck.valid) {
      setPassError(passwordCheck.error || 'A nova senha não atende aos requisitos mínimos de segurança.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassError('As senhas informadas não coincidem.');
      return;
    }
    const { configured: runtimeConfigured, client: runtimeSupabase } =
      await resolveClientSupabase();
    if (!runtimeConfigured) {
      setPassError('Supabase Auth não configurado neste ambiente.');
      return;
    }

    setUpdatingPass(true);
    try {
      const { error } = await runtimeSupabase.auth.updateUser({ password: newPassword });
      if (error) {
        setPassError(error.message || 'Não foi possível alterar a senha.');
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      setPassMessage('Senha atualizada com sucesso!');
    } catch {
      setPassError('Erro de comunicação ao atualizar senha.');
    } finally {
      setUpdatingPass(false);
    }
  };

  if (authLoading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="w-10 h-10 rounded-full border-4 border-primary/20 border-t-primary animate-spin mx-auto" />
      </div>
    );
  }

  if (!user || !profile) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4">
          <span className="material-symbols-outlined text-primary text-4xl">account_circle</span>
          <h1 className="text-xl font-extrabold text-on-surface">
            Minha Conta &amp; Configurações Cadastrais
          </h1>
          <p className="text-xs text-on-surface-variant max-w-md mx-auto">
            {isDemoMode
              ? 'Você está no Ambiente Modelo. Para gerenciar seus dados empresariais, documentos KYC e senha, entre com sua conta oficial.'
              : 'Faça login para editar seus dados cadastrais, endereço logístico, documentos KYC e senha de acesso.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              href="/login?redirect=/perfil"
              className="px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl"
            >
              Entrar na Conta
            </Link>
            <Link
              href="/cadastro"
              className="px-5 py-2.5 bg-secondary text-white text-xs font-bold rounded-xl"
            >
              Criar Conta Oficial
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container pb-4">
        <div>
          <span className="text-[11px] font-bold uppercase text-primary block">
            {profile.role.toUpperCase()} • {profile.statusAprovacao === 'aprovado' ? 'KYC Homologado' : 'KYC em Análise'}
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
            Perfil, Endereço &amp; Segurança da Conta
          </h1>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Link
            href="/notificacoes"
            className="px-4 py-2 bg-surface-container hover:bg-surface-container-high font-bold rounded-xl"
          >
            Notificações
          </Link>
          <Link
            href="/carteira"
            className="px-4 py-2 bg-surface-container hover:bg-surface-container-high font-bold rounded-xl"
          >
            Carteira &amp; Extrato
          </Link>
        </div>
      </div>

      <CompanyProfileAndKycCard />

      <form
        onSubmit={handlePasswordChange}
        className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4 text-xs"
      >
        <div className="flex items-center gap-2 border-b border-surface-container pb-3">
          <span className="material-symbols-outlined text-primary text-[20px]">key</span>
          <h2 className="font-extrabold text-base text-on-surface">Alteração de Senha de Acesso</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-bold uppercase mb-1">Nova Senha:</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={8}
              required
              placeholder="Mínimo 8 caracteres fortes"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
          <div>
            <label className="block font-bold uppercase mb-1">Confirmar Nova Senha:</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              minLength={8}
              required
              placeholder="Repita a nova senha"
              className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30"
            />
          </div>
        </div>

        <PasswordStrengthMeter
          password={newPassword}
          context={{ email: profile?.email, cpf: profile?.cpf, cnpj: profile?.cnpj }}
        />

        {passError && (
          <div className="p-3 rounded-xl bg-error-container text-on-error-container font-bold">
            {passError}
          </div>
        )}
        {passMessage && (
          <div className="p-3 rounded-xl bg-secondary-container/25 border border-secondary/30 text-secondary font-bold">
            {passMessage}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={updatingPass}
            className="px-5 py-2.5 bg-primary hover:bg-primary-container text-white font-bold rounded-xl disabled:opacity-50"
          >
            {updatingPass ? 'Atualizando...' : 'Atualizar Senha'}
          </button>
        </div>
      </form>
    </div>
  );
}
