'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { resolveClientSupabase } from '@/lib/supabase';
import {
  formatCnpj,
  formatCpf,
  formatPhoneBr,
  isValidCnpjDigits,
  isValidCpfDigits,
  validateDocumentInput,
} from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { PasswordStrengthMeter } from '@/components/PasswordStrengthMeter';
import { validateStrongPassword } from '@/lib/password-policy';
import {
  clearCadastroDraft,
  hasSubstantialDraftData,
  readCadastroDraft,
  writeCadastroDraft,
} from '@/lib/cadastro-draft';
import { clearClientCartOnly } from '@/lib/cart-store';
import type { PerfilComercial, TipoPessoa } from '@/lib/types';

interface ValidationErrorDetail {
  campo: string;
  motivo: string;
}

type ProfileCardOption = {
  id: PerfilComercial;
  titulo: string;
  subtitulo: string;
  icon: string;
  defaultPessoa: TipoPessoa;
};

const PROFILE_OPTIONS: ProfileCardOption[] = [
  {
    id: 'comprador',
    titulo: 'Comprador',
    subtitulo: 'Supermercados, mercearias, atacarejos e compradores individuais.',
    icon: 'storefront',
    defaultPessoa: 'PJ',
  },
  {
    id: 'fornecedor',
    titulo: 'Fornecedor',
    subtitulo: 'Indústrias, cerealistas, produtores e distribuidoras atacadistas.',
    icon: 'factory',
    defaultPessoa: 'PJ',
  },
  {
    id: 'anunciante',
    titulo: 'Vendedor / Anunciante',
    subtitulo: 'Pequenos mercados ou lojistas liquidando estoque parado e fardos.',
    icon: 'sell',
    defaultPessoa: 'PJ',
  },
  {
    id: 'empresa',
    titulo: 'Empresa (CNPJ)',
    subtitulo: 'Conta corporativa completa para comprar e vender sob o mesmo CNPJ.',
    icon: 'apartment',
    defaultPessoa: 'PJ',
  },
  {
    id: 'pessoa_fisica',
    titulo: 'Pessoa Física (CPF)',
    subtitulo: 'Produtor rural, comprador autônomo ou comerciante sem CNPJ.',
    icon: 'person',
    defaultPessoa: 'PF',
  },
];

export default function CadastroPage() {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const { setEnvMode, openTutorial } = useEnvironment();

  const [perfilComercial, setPerfilComercial] = useState<PerfilComercial>('comprador');
  const [tipoPessoa, setTipoPessoa] = useState<TipoPessoa>('PJ');
  const [rolePreferida, setRolePreferida] = useState<'comprador' | 'fornecedor'>('comprador');

  const [cpf, setCpf] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [razaoSocial, setRazaoSocial] = useState('');
  const [nomeFantasia, setNomeFantasia] = useState('');
  const [cnae, setCnae] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [telefone, setTelefone] = useState('');
  const [cidade, setCidade] = useState('São Paulo');
  const [uf, setUf] = useState('SP');

  const [validatingCnpj, setValidatingCnpj] = useState(false);
  const [cnpjVerified, setCnpjVerified] = useState(false);
  const [cnpjError, setCnpjError] = useState<string | null>(null);
  const [cnpjMotivos, setCnpjMotivos] = useState<string[]>([]);
  const [situacaoReceita, setSituacaoReceita] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [aceitouTermos, setAceitouTermos] = useState(false);
  const [termosValidado, setTermosValidado] = useState(false);
  const [privacidadeValidada, setPrivacidadeValidada] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitErrors, setSubmitErrors] = useState<ValidationErrorDetail[]>([]);
  const [approvedModal, setApprovedModal] = useState(false);
  const [createdSummary, setCreatedSummary] = useState<{
    titular: string;
    perfil: string;
    email: string;
  } | null>(null);
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false);
  const [redirectRoute, setRedirectRoute] = useState('/painel/comprador?env=original&welcome=1');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [kycUploadWarning, setKycUploadWarning] = useState<string | null>(null);
  const docInputRef = React.useRef<HTMLInputElement | null>(null);
  const skipDraftSaveRef = React.useRef(false);

  useEffect(() => {
    const syncFromStorage = () => {
      const saved = readCadastroDraft();
      if (saved) {
        setPerfilComercial(saved.perfilComercial);
        setTipoPessoa(saved.tipoPessoa);
        setRolePreferida(saved.rolePreferida);
        setCpf(saved.cpf);
        setCnpj(saved.cnpj);
        setRazaoSocial(saved.razaoSocial);
        setNomeFantasia(saved.nomeFantasia);
        setCnae(saved.cnae);
        setEmail(saved.email);
        setTelefone(saved.telefone);
        setCidade(saved.cidade || 'São Paulo');
        setUf(saved.uf || 'SP');
        setCnpjVerified(saved.cnpjVerified);
        setSituacaoReceita(saved.situacaoReceita);
        setAceitouTermos(saved.aceitouTermos);
        setTermosValidado(saved.termosValidado);
        setPrivacidadeValidada(saved.privacidadeValidada);
      }

      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const docValidado = params.get('docValidado');
        const tipoParam = params.get('tipo');
        const tipoMap: Record<string, ProfileCardOption | undefined> = {
          comprador: PROFILE_OPTIONS.find((p) => p.id === 'comprador'),
          fornecedor: PROFILE_OPTIONS.find((p) => p.id === 'fornecedor'),
          anunciante: PROFILE_OPTIONS.find((p) => p.id === 'anunciante'),
          empresa: PROFILE_OPTIONS.find((p) => p.id === 'empresa'),
          pf: PROFILE_OPTIONS.find((p) => p.id === 'pessoa_fisica'),
          pessoa_fisica: PROFILE_OPTIONS.find((p) => p.id === 'pessoa_fisica'),
        };
        const chosenFromUrl = tipoParam ? tipoMap[tipoParam.toLowerCase()] : undefined;
        if (chosenFromUrl && !docValidado) {
          setPerfilComercial(chosenFromUrl.id);
          setTipoPessoa(chosenFromUrl.defaultPessoa);
          if (chosenFromUrl.id === 'fornecedor' || chosenFromUrl.id === 'anunciante') {
            setRolePreferida('fornecedor');
          } else if (chosenFromUrl.id === 'comprador' || chosenFromUrl.id === 'pessoa_fisica') {
            setRolePreferida('comprador');
          }
        }
        if (docValidado === 'termos') {
          setRestoredNotice(
            'Termos de Uso validados! Seus dados preenchidos foram preservados no formulário abaixo.'
          );
        } else if (docValidado === 'privacidade') {
          setRestoredNotice(
            'Política de Privacidade (LGPD) validada! Seus dados preenchidos foram preservados no formulário abaixo.'
          );
        } else if (hasSubstantialDraftData(saved)) {
          setRestoredNotice(
            'Dados preenchidos anteriormente restaurados automaticamente para você continuar seu cadastro.'
          );
        }
      }
      setDraftHydrated(true);
    };

    syncFromStorage();

    const syncLegalFlags = () => {
      const latest = readCadastroDraft();
      if (!latest) return;
      setTermosValidado(latest.termosValidado);
      setPrivacidadeValidada(latest.privacidadeValidada);
      if (latest.termosValidado && latest.privacidadeValidada) {
        setAceitouTermos(true);
      }
    };

    window.addEventListener('storage', syncLegalFlags);
    window.addEventListener('focus', syncLegalFlags);
    return () => {
      window.removeEventListener('storage', syncLegalFlags);
      window.removeEventListener('focus', syncLegalFlags);
    };
  }, []);

  useEffect(() => {
    if (!draftHydrated || approvedModal || skipDraftSaveRef.current) return;
    const draftPayload = {
      perfilComercial,
      tipoPessoa,
      rolePreferida,
      cpf,
      cnpj,
      razaoSocial,
      nomeFantasia,
      cnae,
      email,
      telefone,
      cidade,
      uf,
      cnpjVerified,
      situacaoReceita,
      aceitouTermos,
      termosValidado,
      privacidadeValidada,
    };
    if (!hasSubstantialDraftData(draftPayload)) return;
    writeCadastroDraft(draftPayload);
  }, [
    draftHydrated,
    approvedModal,
    perfilComercial,
    tipoPessoa,
    rolePreferida,
    cpf,
    cnpj,
    razaoSocial,
    nomeFantasia,
    cnae,
    email,
    telefone,
    cidade,
    uf,
    cnpjVerified,
    situacaoReceita,
    aceitouTermos,
    termosValidado,
    privacidadeValidada,
  ]);

  const handleResetDraft = () => {
    clearCadastroDraft();
    setPerfilComercial('comprador');
    setTipoPessoa('PJ');
    setRolePreferida('comprador');
    setCpf('');
    setCnpj('');
    setRazaoSocial('');
    setNomeFantasia('');
    setCnae('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setTelefone('');
    setCidade('São Paulo');
    setUf('SP');
    setCnpjVerified(false);
    setSituacaoReceita(null);
    setCnpjError(null);
    setCnpjMotivos([]);
    setAceitouTermos(false);
    setTermosValidado(false);
    setPrivacidadeValidada(false);
    setRestoredNotice(null);
    setSubmitError(null);
    setSubmitErrors([]);
    setSelectedFiles([]);
    setSelectedDocs([]);
  };

  const persistCurrentDraftNow = () => {
    writeCadastroDraft({
      perfilComercial,
      tipoPessoa,
      rolePreferida,
      cpf,
      cnpj,
      razaoSocial,
      nomeFantasia,
      cnae,
      email,
      telefone,
      cidade,
      uf,
      cnpjVerified,
      situacaoReceita,
      aceitouTermos,
      termosValidado,
      privacidadeValidada,
    });
  };

  const handleSelectProfileOption = (opt: ProfileCardOption) => {
    setPerfilComercial(opt.id);
    setTipoPessoa(opt.defaultPessoa);
    if (opt.id === 'fornecedor' || opt.id === 'anunciante') {
      setRolePreferida('fornecedor');
    } else if (opt.id === 'comprador' || opt.id === 'pessoa_fisica') {
      setRolePreferida('comprador');
    }
    setSubmitError(null);
    setSubmitErrors([]);
  };

  const verifyCnpjAtReceita = async (
    cnpjValue: string
  ): Promise<{ ok: boolean; error?: string; motivos?: string[] }> => {
    setCnpjError(null);
    setCnpjMotivos([]);
    setCnpjVerified(false);
    setSituacaoReceita(null);

    const digits = cnpjValue.replace(/\D/g, '');
    if (!isValidCnpjDigits(cnpjValue)) {
      const msg =
        digits.length !== 14
          ? `CNPJ incompleto (${digits.length}/14 dígitos informados).`
          : 'CNPJ inválido: os dígitos verificadores (DV) não conferem com a regra oficial da Receita Federal.';
      const motivos = [msg];
      setCnpjError(msg);
      setCnpjMotivos(motivos);
      return { ok: false, error: msg, motivos };
    }

    setValidatingCnpj(true);

    try {
      const res = await fetch(
        `/api/cnpj?cnpj=${encodeURIComponent(cnpjValue)}&role=${encodeURIComponent(rolePreferida)}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      const situacao = String(data?.situacaoCadastral || '').toUpperCase();

      if (!res.ok || !data?.verified || situacao !== 'ATIVA') {
        if (situacao) setSituacaoReceita(situacao);
        setCnpjVerified(false);
        const empresaLabel = data?.razaoSocial ? `${data.razaoSocial}: ` : '';
        const errMsg = `${empresaLabel}${
          data?.error ||
          'CNPJ irregular ou não ativo na Receita Federal. Apenas empresas com situação ATIVA podem se cadastrar.'
        }`;
        const motivos = Array.isArray(data?.motivos)
          ? (data.motivos as string[])
          : [errMsg];
        setCnpjError(errMsg);
        setCnpjMotivos(motivos);
        return { ok: false, error: errMsg, motivos };
      }

      setRazaoSocial(data.razaoSocial || '');
      setNomeFantasia(data.nomeFantasia || '');
      setCnae(data.cnae || '');
      if (data.cidade) setCidade(data.cidade);
      if (data.uf) setUf(data.uf);
      setSituacaoReceita('ATIVA');
      setCnpjVerified(true);
      setCnpjMotivos([]);
      return { ok: true };
    } catch {
      const msg = 'Falha de comunicação ao consultar Receita Federal. Tente novamente.';
      setCnpjError(msg);
      setCnpjMotivos([msg]);
      return { ok: false, error: msg, motivos: [msg] };
    } finally {
      setValidatingCnpj(false);
    }
  };

  const handleConsultCnpj = async () => {
    if (!cnpj.trim()) return;
    await verifyCnpjAtReceita(cnpj);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitErrors([]);

    const issues: ValidationErrorDetail[] = [];

    if (tipoPessoa === 'PF') {
      const cpfDigits = cpf.replace(/\D/g, '');
      if (!isValidCpfDigits(cpf)) {
        issues.push({
          campo: 'CPF do Titular',
          motivo:
            cpfDigits.length !== 11
              ? `CPF incompleto (${cpfDigits.length}/11 dígitos informados).`
              : 'CPF inválido: dígitos verificadores incorretos ou sequência repetida.',
        });
      }
      if (razaoSocial.trim().length < 3) {
        issues.push({
          campo: 'Nome Completo',
          motivo: 'Informe seu nome completo (mínimo 3 caracteres).',
        });
      }
    } else {
      const cnpjDigits = cnpj.replace(/\D/g, '');
      if (!isValidCnpjDigits(cnpj)) {
        issues.push({
          campo: 'CNPJ da Empresa',
          motivo:
            cnpjDigits.length !== 14
              ? `CNPJ incompleto (${cnpjDigits.length}/14 dígitos informados).`
              : 'CNPJ inválido: dígitos verificadores (DV) incorretos.',
        });
      }
      if (cpf.trim() && !isValidCpfDigits(cpf)) {
        issues.push({
          campo: 'CPF do Responsável Legal',
          motivo: 'Os 11 dígitos do CPF do responsável legal não conferem.',
        });
      }
      if (razaoSocial.trim().length < 3) {
        issues.push({
          campo: 'Razão Social',
          motivo: 'Informe ou consulte a Razão Social da empresa (mínimo 3 caracteres).',
        });
      }
      if (nomeFantasia.trim().length < 2) {
        issues.push({
          campo: 'Nome Fantasia',
          motivo: 'Informe o Nome Fantasia da loja, mercado ou indústria.',
        });
      }
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      issues.push({
        campo: 'E-mail de Acesso',
        motivo: 'Informe um endereço de e-mail válido (ex: contato@suaempresa.com.br).',
      });
    }

    if (telefone.replace(/\D/g, '').length < 10) {
      issues.push({
        campo: 'Telefone / WhatsApp',
        motivo: 'Informe DDD + número completo (mínimo 10 dígitos).',
      });
    }

    if (!cidade.trim() || uf.trim().length !== 2) {
      issues.push({
        campo: 'Cidade / UF',
        motivo: 'Informe a Cidade e a sigla UF com 2 letras (ex: São Paulo / SP).',
      });
    }

    const passwordCheck = validateStrongPassword(password, { email: cleanEmail, cpf, cnpj });
    if (!passwordCheck.valid) {
      for (const m of passwordCheck.motivos) {
        issues.push({ campo: 'Senha de Acesso', motivo: m });
      }
    }

    if (!confirmPassword || password !== confirmPassword) {
      issues.push({
        campo: 'Confirmar Senha',
        motivo: 'A confirmação de senha está vazia ou não coincide com a senha digitada.',
      });
    }

    if (!aceitouTermos) {
      issues.push({
        campo: 'Termos de Uso e Política de Privacidade (LGPD)',
        motivo:
          'Clique nos links para verificar os documentos e marque o aceite obrigatório para concluir o cadastro.',
      });
    }

    if (tipoPessoa === 'PJ' && isValidCnpjDigits(cnpj) && (!cnpjVerified || situacaoReceita !== 'ATIVA')) {
      const rfOutcome = await verifyCnpjAtReceita(cnpj);
      if (!rfOutcome.ok) {
        const motivos = rfOutcome.motivos && rfOutcome.motivos.length > 0
          ? rfOutcome.motivos
          : [rfOutcome.error || 'CNPJ irregular na Receita Federal.'];
        for (const m of motivos) {
          issues.push({ campo: 'Receita Federal (CNPJ)', motivo: m });
        }
      }
    }

    if (issues.length > 0) {
      setSubmitErrors(issues);
      setSubmitError(
        `Foram encontradas ${issues.length} pendência(s) na validação do seu cadastro. Confira os motivos abaixo:`
      );
      return;
    }

    const { configured: runtimeConfigured, client: runtimeSupabase } =
      await resolveClientSupabase();
    if (!runtimeConfigured) {
      const msg =
        'Serviço de autenticação não configurado no servidor. Verifique as variáveis de ambiente do Supabase no painel de hospedagem.';
      setSubmitError(msg);
      setSubmitErrors([{ campo: 'Configuração do Servidor', motivo: msg }]);
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/cadastro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipoPessoa,
          perfilComercial,
          rolePreferida,
          email: cleanEmail,
          password,
          razaoSocial,
          nomeFantasia: nomeFantasia || razaoSocial,
          cpf: cpf || undefined,
          cnpj: tipoPessoa === 'PJ' ? cnpj : undefined,
          telefone,
          cidade,
          uf,
          aceitouTermos,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const apiMotivos = Array.isArray(data?.motivos)
          ? (data.motivos as ValidationErrorDetail[])
          : [
              {
                campo: 'Validação de Cadastro',
                motivo: data?.error || 'Não foi possível concluir seu cadastro oficial.',
              },
            ];
        setSubmitError(data?.error || 'Não foi possível concluir seu cadastro oficial.');
        setSubmitErrors(apiMotivos);
        setSubmitting(false);
        return;
      }

      // Efetua login automático na conta recém-criada no Supabase Auth quando já confirmada
      let signInErr: Error | null = null;
      if (data?.session?.access_token && data?.session?.refresh_token) {
        const { error: setSessErr } = await runtimeSupabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });
        signInErr = setSessErr;
      } else if (data?.requiresEmailConfirmation) {
        signInErr = new Error('confirmation_required');
      } else {
        const { error: pwErr } = await runtimeSupabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        signInErr = pwErr;
      }

      if (!signInErr) {
        await refreshProfile();
        setEnvMode('original');
        setNeedsEmailConfirm(false);

        if (selectedFiles.length > 0) {
          let failedCount = 0;
          for (const file of selectedFiles) {
            try {
              const fd = new FormData();
              fd.append('file', file);
              fd.append('bucket', 'kyc-docs');
              fd.append('tipoDocumento', 'contrato_social');
              const upRes = await fetch('/api/upload', { method: 'POST', body: fd });
              if (!upRes.ok) failedCount += 1;
            } catch {
              failedCount += 1;
            }
          }
          if (failedCount > 0) {
            setKycUploadWarning(
              `${failedCount} arquivo(s) não pôde(ram) ser anexado(s) agora. Você pode reenviá-los no seu painel.`
            );
          }
        }
      } else {
        setNeedsEmailConfirm(true);
      }

      const summarySnapshot = {
        titular: nomeFantasia || razaoSocial,
        perfil: perfilComercial,
        email: cleanEmail,
      };
      skipDraftSaveRef.current = true;
      clearCadastroDraft();
      clearClientCartOnly();
      handleResetDraft();
      setCreatedSummary(summarySnapshot);
      setRedirectRoute(data?.redirectTo || '/painel/comprador?env=original&welcome=1');
      setApprovedModal(true);
    } catch {
      const msg = 'Falha inesperada ao finalizar cadastro oficial.';
      setSubmitError(msg);
      setSubmitErrors([{ campo: 'Conexão / Servidor', motivo: msg }]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 text-xs font-extrabold">
          <span className="material-symbols-outlined text-[16px]">verified_user</span>
          Ambiente Original • Cadastro Oficial Real (Sem Dados Demonstrativos)
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
          Crie Sua Conta Oficial no Varejista Online
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant max-w-3xl">
          Gostou de conhecer o Varejista Online? Escolha abaixo o perfil mais adequado e informe apenas os dados necessários. Você iniciará com seu próprio painel limpo e seguro, sem herdar registros fictícios.
        </p>
      </div>

      {/* Seletor Multiperfil (PF, Empresa, Comprador, Fornecedor, Vendedor/Anunciante) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {PROFILE_OPTIONS.map((opt) => {
          const active = perfilComercial === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectProfileOption(opt)}
              className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between gap-2 ${
                active
                  ? 'border-primary bg-primary-fixed/25 shadow-md ring-2 ring-primary'
                  : 'border-outline-variant/40 bg-surface-container-low hover:border-primary/50'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[20px]">{opt.icon}</span>
                <span className="font-extrabold text-xs text-on-surface">{opt.titulo}</span>
              </div>
              <p className="text-[11px] text-on-surface-variant leading-snug">{opt.subtitulo}</p>
            </button>
          );
        })}
      </div>

      {/* Bloco de Acesso Exclusivo Administrador */}
      <div className="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-tertiary text-[22px]">shield_person</span>
          <div>
            <strong className="text-on-surface block">
              Cadastro de Administrador (Acesso Exclusivo e Controlado)
            </strong>
            <span className="text-on-surface-variant">
              Administradores autenticam exclusivamente via CPF (sem CNPJ) e chave exclusiva em rota controlada.
            </span>
          </div>
        </div>
        <Link
          href="/login?tab=admin"
          className="px-4 py-2 rounded-xl bg-tertiary text-white font-bold text-xs shrink-0 text-center hover:opacity-90 transition-opacity"
        >
          Acessar Login Admin (CPF)
        </Link>
      </div>

      {/* Formulário Oficial */}
      <div className="bg-surface-container-lowest p-6 sm:p-8 rounded-2xl border border-outline-variant/30 shadow-sm space-y-6">
        {(() => {
          const activeOption = PROFILE_OPTIONS.find((o) => o.id === perfilComercial) || PROFILE_OPTIONS[0];
          const actingAsSupplier =
            perfilComercial === 'fornecedor' ||
            perfilComercial === 'anunciante' ||
            ((perfilComercial === 'empresa' || perfilComercial === 'pessoa_fisica') &&
              rolePreferida === 'fornecedor');
          return (
            <div className="p-4 rounded-xl bg-primary-fixed/15 border border-primary/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-primary text-[22px] mt-0.5">
                  {activeOption.icon}
                </span>
                <div>
                  <div className="font-extrabold text-on-surface flex flex-wrap items-center gap-2">
                    <span>Cadastro Independente: {activeOption.titulo}</span>
                    <span className="px-2 py-0.5 rounded-full bg-surface-container-lowest border border-outline-variant/40 text-[10px] font-bold uppercase text-primary">
                      {actingAsSupplier ? 'Perfil Vendedor / Fornecedor' : 'Perfil Comprador B2B'}
                    </span>
                  </div>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    Cada perfil opera de forma separada e independente. Um mesmo CNPJ pode manter cadastros distintos de Comprador, Fornecedor, Anunciante ou Empresa usando e-mails próprios.
                  </p>
                </div>
              </div>
            </div>
          );
        })()}

        {restoredNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <span className="material-symbols-outlined text-[18px] text-emerald-700">restore</span>
              <span>{restoredNotice}</span>
            </div>
            <button
              type="button"
              onClick={handleResetDraft}
              className="text-[11px] font-bold text-emerald-800 hover:underline shrink-0 text-left sm:text-right"
            >
              Limpar rascunho
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-5 text-xs">
          {/* Tipo de Pessoa + Atuação Comercial quando aplicável */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-2 border-b border-surface-container">
            <div>
              <label className="block font-bold text-on-surface uppercase mb-1.5">
                Modalidade Documental:
              </label>
              <div className="flex bg-surface-container-low p-1 rounded-xl border border-outline-variant/30">
                <button
                  type="button"
                  onClick={() => {
                    setTipoPessoa('PF');
                    setCnpjError(null);
                  }}
                  className={`flex-1 py-2 rounded-lg font-bold transition-all ${
                    tipoPessoa === 'PF'
                      ? 'bg-surface-container-lowest text-primary shadow-sm'
                      : 'text-on-surface-variant'
                  }`}
                >
                  Pessoa Física (CPF)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTipoPessoa('PJ');
                    setCnpjError(null);
                  }}
                  className={`flex-1 py-2 rounded-lg font-bold transition-all ${
                    tipoPessoa === 'PJ'
                      ? 'bg-surface-container-lowest text-primary shadow-sm'
                      : 'text-on-surface-variant'
                  }`}
                >
                  Empresa (CNPJ)
                </button>
              </div>
            </div>

            {(perfilComercial === 'empresa' || perfilComercial === 'pessoa_fisica') && (
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1.5">
                  Objetivo Principal Inicial:
                </label>
                <div className="flex bg-surface-container-low p-1 rounded-xl border border-outline-variant/30">
                  <button
                    type="button"
                    onClick={() => setRolePreferida('comprador')}
                    className={`flex-1 py-2 rounded-lg font-bold transition-all ${
                      rolePreferida === 'comprador'
                        ? 'bg-surface-container-lowest text-primary shadow-sm'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    Comprar Lotes
                  </button>
                  <button
                    type="button"
                    onClick={() => setRolePreferida('fornecedor')}
                    className={`flex-1 py-2 rounded-lg font-bold transition-all ${
                      rolePreferida === 'fornecedor'
                        ? 'bg-surface-container-lowest text-secondary shadow-sm'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    Vender / Anunciar
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Documento Principal (CPF ou CNPJ) */}
          {tipoPessoa === 'PF' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-on-surface uppercase tracking-wide mb-1">
                  1. CPF do Titular (obrigatório):
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={14}
                  placeholder="000.000.000-00"
                  value={cpf}
                  onChange={(e) => {
                    setCpf(formatCpf(e.target.value));
                    setSubmitError(null);
                  }}
                  className="w-full bg-surface-container-low px-4 py-2.5 rounded-xl border border-outline-variant/40 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary"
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
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">
                  Nome Completo:
                </label>
                <input
                  type="text"
                  value={razaoSocial}
                  onChange={(e) => setRazaoSocial(e.target.value)}
                  placeholder="Seu nome completo"
                  className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 text-sm"
                  required
                />
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="block font-bold text-on-surface uppercase tracking-wide">
                  1. Consulta de CNPJ na Receita Federal / Sintegra:
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={18}
                    placeholder="00.000.000/0001-00"
                    value={cnpj}
                    onChange={(e) => {
                      setCnpj(formatCnpj(e.target.value));
                      setCnpjVerified(false);
                      setSituacaoReceita(null);
                      setCnpjError(null);
                    }}
                    className="flex-1 bg-surface-container-low px-4 py-2.5 rounded-xl border border-outline-variant/40 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                  <button
                    type="button"
                    onClick={handleConsultCnpj}
                    disabled={validatingCnpj || !cnpj}
                    className="bg-primary hover:bg-primary-container text-white px-5 py-2.5 rounded-xl font-bold transition-colors disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                  >
                    {validatingCnpj ? (
                      <span>Consultando...</span>
                    ) : (
                      <>
                        <span className="material-symbols-outlined text-[16px]">sync</span>
                        <span>Validar CNPJ</span>
                      </>
                    )}
                  </button>
                </div>
                {cnpj.replace(/\D/g, '').length > 0 && !cnpjVerified && !cnpjError && (() => {
                  const check = validateDocumentInput(cnpj, 'cnpj');
                  return (
                    <p
                      className={`text-[11px] font-semibold ${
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

              {cnpjError && (
                <div className="p-3.5 bg-error-container text-on-error-container rounded-xl text-xs space-y-1.5 border border-error/30">
                  <div className="font-extrabold flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px]">gpp_bad</span>
                    <span>Validação Receita Federal Reprovada</span>
                  </div>
                  <p className="font-semibold">{cnpjError}</p>
                  {cnpjMotivos.length > 0 && (
                    <ul className="list-disc pl-5 space-y-0.5 text-[11px] font-medium">
                      {cnpjMotivos.map((motivo, idx) => (
                        <li key={idx}>{motivo}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {cnpjVerified && (
                <div className="p-3 bg-secondary-container/20 rounded-xl border border-secondary/30 flex items-center gap-2 text-secondary font-bold">
                  <span className="material-symbols-outlined text-[20px]">check_circle</span>
                  <span>
                    CNPJ Regularizado ({situacaoReceita || 'ATIVA'}) • Receita Federal
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">Razão Social:</label>
                  <input
                    type="text"
                    value={razaoSocial}
                    onChange={(e) => setRazaoSocial(e.target.value)}
                    placeholder="Nome empresarial registrado"
                    className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">Nome Fantasia:</label>
                  <input
                    type="text"
                    value={nomeFantasia}
                    onChange={(e) => setNomeFantasia(e.target.value)}
                    placeholder="Nome da loja, mercado ou indústria"
                    className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">CNAE Principal (opcional):</label>
                <input
                  type="text"
                  value={cnae}
                  onChange={(e) => setCnae(e.target.value)}
                  placeholder="Atividade econômica principal"
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                />
              </div>
            </>
          )}

          {/* Contato, Localização e Nome Fantasia/Apelido quando PF */}
          {tipoPessoa === 'PF' && (
            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">
                Nome Comercial / Como deseja aparecer (opcional):
              </label>
              <input
                type="text"
                value={nomeFantasia}
                onChange={(e) => setNomeFantasia(e.target.value)}
                placeholder="Ex: Sítio Boa Vista, Comércio João Silva..."
                className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">E-mail de Acesso:</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contato@suaempresa.com.br"
                className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                required
              />
            </div>

            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">Telefone / WhatsApp:</label>
              <input
                type="tel"
                inputMode="tel"
                maxLength={15}
                value={telefone}
                onChange={(e) => setTelefone(formatPhoneBr(e.target.value))}
                placeholder="(11) 99999-0000"
                className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                required
              />
            </div>

            <div>
              <label className="block font-bold text-on-surface uppercase mb-1">Cidade / UF:</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={cidade}
                  onChange={(e) => setCidade(e.target.value)}
                  className="flex-1 bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                  required
                />
                <input
                  type="text"
                  maxLength={2}
                  value={uf}
                  onChange={(e) => setUf(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
                  className="w-14 bg-surface-container-low px-2 py-2 rounded-xl border border-outline-variant/30 text-xs uppercase text-center"
                  required
                />
              </div>
            </div>
          </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">
                    Senha Forte de Acesso Oficial (mínimo 8 caracteres):
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Ex: Varejista#2026"
                      className="w-full bg-surface-container-low px-3 py-2 pr-10 rounded-xl border border-outline-variant/30 text-xs"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface p-1"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {showPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">
                    Confirmar Senha:
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a senha forte"
                    className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs"
                    required
                  />
                  {confirmPassword.length > 0 && password !== confirmPassword && (
                    <p className="mt-1 text-[11px] font-bold text-error">
                      As senhas informadas não coincidem.
                    </p>
                  )}
                </div>
              </div>

              <PasswordStrengthMeter password={password} context={{ email, cpf, cnpj }} />

          {/* Documentação Opcional para PJ */}
          {tipoPessoa === 'PJ' && (
            <div className="p-4 bg-surface-container-low rounded-xl border border-dashed border-outline-variant space-y-2">
              <span className="font-bold text-on-surface block uppercase">
                Documentação de Habilitação Sanitária &amp; Fiscal (Opcional neste momento):
              </span>
              <p className="text-[11px] text-on-surface-variant">
                Anexe cópia do Contrato Social ou Licença Sanitária para ampliar seu limite Escrow corporativo.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <input
                  ref={docInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    setSelectedFiles(files);
                    setSelectedDocs(files.map((f) => f.name));
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  className="px-3 py-1.5 bg-white border border-outline-variant rounded-lg text-xs font-semibold text-primary hover:bg-surface-container transition-colors"
                >
                  + Selecionar Arquivos (.PDF ou .PNG)
                </button>
                <span className="text-[10px] text-outline">
                  {selectedDocs.length > 0
                    ? `${selectedDocs.length} arquivo(s): ${selectedDocs.join(', ')}`
                    : 'Nenhum arquivo enviado ainda'}
                </span>
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/30 space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-on-surface">
              <input
                type="checkbox"
                checked={aceitouTermos}
                onChange={(e) => setAceitouTermos(e.target.checked)}
                className="mt-0.5 rounded border-outline-variant text-primary focus:ring-primary"
                required
              />
              <span>
                Li e aceito os{' '}
                <Link
                  href="/termos-de-uso?retorno=/cadastro"
                  onClick={persistCurrentDraftNow}
                  className="font-bold text-primary hover:underline"
                >
                  Termos de Uso
                </Link>{' '}
                e a{' '}
                <Link
                  href="/politica-de-privacidade?retorno=/cadastro"
                  onClick={persistCurrentDraftNow}
                  className="font-bold text-primary hover:underline"
                >
                  Política de Privacidade (LGPD)
                </Link>{' '}
                do Varejista Online (seus dados digitados permanecem salvos ao consultar e retornar).
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2 pl-6 text-[11px]">
              <Link
                href="/termos-de-uso?retorno=/cadastro"
                onClick={persistCurrentDraftNow}
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold ${
                  termosValidado
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-surface-container text-on-surface-variant hover:text-primary'
                }`}
              >
                <span className="material-symbols-outlined text-[13px]">
                  {termosValidado ? 'check_circle' : 'open_in_new'}
                </span>
                <span>
                  Termos de Uso: {termosValidado ? 'Validado' : 'Verificar e validar'}
                </span>
              </Link>
              <Link
                href="/politica-de-privacidade?retorno=/cadastro"
                onClick={persistCurrentDraftNow}
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold ${
                  privacidadeValidada
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-surface-container text-on-surface-variant hover:text-primary'
                }`}
              >
                <span className="material-symbols-outlined text-[13px]">
                  {privacidadeValidada ? 'check_circle' : 'open_in_new'}
                </span>
                <span>
                  Política de Privacidade (LGPD):{' '}
                  {privacidadeValidada ? 'Validada' : 'Verificar e validar'}
                </span>
              </Link>
            </div>
          </div>

          {(submitError || submitErrors.length > 0) && (
            <div
              role="alert"
              className="p-4 bg-error-container text-on-error-container rounded-xl text-xs space-y-2 border border-error/30"
            >
              <div className="font-extrabold flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px]">error</span>
                <span>{submitError || 'Motivos da falha na validação:'}</span>
              </div>
              {submitErrors.length > 0 && (
                <ul className="list-disc pl-5 space-y-1 text-[11px] font-medium">
                  {submitErrors.map((item, idx) => (
                    <li key={`${item.campo}-${idx}`}>
                      <strong>{item.campo}:</strong> {item.motivo}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 bg-primary hover:bg-primary-container text-white font-extrabold text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <span>Criando Perfil Oficial no Supabase...</span>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[20px]">how_to_reg</span>
                  <span>Criar Minha Conta Oficial no Ambiente Original</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Modal de Conta Oficial Criada */}
      {approvedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl max-w-md w-full p-6 shadow-2xl border border-outline-variant/30 space-y-5 text-center animate-in fade-in zoom-in-95">
            <div className="w-16 h-16 rounded-full bg-secondary-container text-secondary flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-4xl">verified</span>
            </div>
            <div>
              <h3 className="font-extrabold text-xl text-on-surface">
                Conta Oficial Criada com Sucesso!
              </h3>
              <p className="text-xs text-on-surface-variant mt-1">
                {needsEmailConfirm
                  ? `Enviamos um link de confirmação para ${createdSummary?.email || ''}. Após confirmar o e-mail, faça seu primeiro login para abrir seu painel oficial.`
                  : 'Seu perfil verdadeiro foi vinculado exclusivamente à sua conta no Ambiente Original, com tutorial inicial pronto para orientar seus primeiros passos.'}
              </p>
            </div>
            <div className="p-3 bg-surface-container-low rounded-xl text-xs text-left space-y-1">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Titular:</span>
                <span className="font-bold text-on-surface">{createdSummary?.titular || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Perfil:</span>
                <span className="font-bold text-secondary uppercase">{createdSummary?.perfil || 'comprador'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Ambiente Ativo:</span>
                <span className="text-emerald-700 font-extrabold">ORIGINAL (Dados Reais)</span>
              </div>
            </div>
            {kycUploadWarning && (
              <div className="p-2.5 bg-tertiary-fixed/40 border border-tertiary/30 rounded-xl text-[11px] text-on-tertiary-fixed font-semibold text-left">
                {kycUploadWarning}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setApprovedModal(false);
                if (needsEmailConfirm) {
                  router.push(`/login?redirect=${encodeURIComponent(redirectRoute)}`);
                  return;
                }
                setEnvMode('original');
                openTutorial(0);
                router.push(redirectRoute);
              }}
              className="w-full py-3 bg-primary hover:bg-primary-container text-white font-bold text-xs rounded-xl shadow-md transition-all"
            >
              {needsEmailConfirm
                ? 'Ir para Login Oficial'
                : 'Acessar Meu Painel com Tutorial Inicial'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
