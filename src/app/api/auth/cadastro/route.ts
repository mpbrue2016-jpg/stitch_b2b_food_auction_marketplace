import { NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabaseJsClient } from '@supabase/supabase-js';
import {
  createServerSupabaseClient,
  mapDbProfileToUserProfile,
} from '@/lib/supabase/server';
import { resolveSupabasePublicEnv } from '@/lib/supabase/config';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import {
  buildAuditHash,
  extractClientIp,
  isValidCnpjDigits,
  isValidCpfDigits,
} from '@/lib/security';
import { isSoleAdminCpf, isSoleAdminEmail } from '@/lib/auth-admin';
import { consultCnpjReceitaFederal } from '@/lib/cnpj-receita';
import { validateStrongPassword } from '@/lib/password-policy';
import { formatCnpj, formatCpf, formatPhoneBr } from '@/lib/format';
import type { PerfilComercial, TipoPessoa } from '@/lib/types';

interface ValidationReasonItem {
  campo: string;
  motivo: string;
}

function translateSignupError(raw?: string | null): {
  message: string;
  status: number;
  motivos: ValidationReasonItem[];
} {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('already') || lower.includes('registered')) {
    const message =
      'Este e-mail já está cadastrado no Varejista Online. Utilize /login ou /recuperar-senha.';
    return {
      message,
      status: 409,
      motivos: [
        { campo: 'E-mail de Acesso', motivo: 'Endereço de e-mail já registrado no Supabase Auth.' },
        { campo: 'Próximo passo', motivo: 'Entre pela tela /login ou redefina a senha em /recuperar-senha.' },
      ],
    };
  }
  if (lower.includes('database error saving new user')) {
    const message =
      'Falha na trigger do banco ao inicializar usuário. Execute supabase/RESET_CADASTRO_E_LOGIN.sql no SQL Editor do Supabase para restaurar a função handle_new_user.';
    return {
      message,
      status: 500,
      motivos: [
        {
          campo: 'Banco de Dados (Trigger on_auth_user_created)',
          motivo:
            'A função SQL handle_new_user() ou a auditoria WORM no Supabase falhou ao gravar o perfil em public.profiles.',
        },
        {
          campo: 'Correção administrativa',
          motivo:
            'Execute supabase/APPLY_ALL_PENDING_MIGRATIONS.sql ou supabase/RESET_CADASTRO_E_LOGIN.sql no SQL Editor do Supabase.',
        },
      ],
    };
  }
  if (lower.includes('invalid') && lower.includes('email')) {
    const message = 'Formato de e-mail rejeitado pelo provedor de autenticação.';
    return {
      message,
      status: 400,
      motivos: [{ campo: 'E-mail de Acesso', motivo: message }],
    };
  }
  if (lower.includes('password') && (lower.includes('weak') || lower.includes('short') || lower.includes('characters'))) {
    const message =
      'A senha não atende aos requisitos mínimos de segurança (mínimo 8 caracteres, maiúscula, minúscula, número e símbolo).';
    return {
      message,
      status: 400,
      motivos: [{ campo: 'Senha', motivo: message }],
    };
  }
  if (lower.includes('duplicate key') || lower.includes('23505')) {
    const message = 'Já existe uma conta cadastrada com este CPF ou CNPJ no banco.';
    return {
      message,
      status: 409,
      motivos: [{ campo: 'CPF / CNPJ', motivo: message }],
    };
  }
  const message = raw || 'Não foi possível concluir seu cadastro oficial.';
  return {
    message,
    status: 400,
    motivos: [{ campo: 'Autenticação Supabase', motivo: message }],
  };
}

export async function POST(req: NextRequest) {
  const { url: supabaseUrl, anonKey: supabaseAnonKey, configured, missing } =
    resolveSupabasePublicEnv();
  if (!configured) {
    return NextResponse.json(
      {
        error: `Variáveis ausentes no servidor (${missing.join(', ')}). Configure-as na hospedagem e faça Redeploy.`,
      },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const {
      tipoPessoa,
      perfilComercial,
      rolePreferida,
      email,
      password,
      razaoSocial,
      nomeFantasia,
      cpf,
      cnpj,
      telefone,
      cidade,
      uf,
      cep,
      logradouro,
      aceitouTermos,
    } = body;

    // Bloqueia terminantemente auto-cadastro administrativo
    if (
      perfilComercial === 'admin' ||
      rolePreferida === 'admin' ||
      body.role === 'admin'
    ) {
      return NextResponse.json(
        {
          error:
            'Acesso de Administrador é exclusivo e controlado internamente. Utilize /login?tab=admin com o CPF e e-mail fixos autorizados.',
        },
        { status: 403 }
      );
    }

    const safeTipoPessoa: TipoPessoa = tipoPessoa === 'PF' ? 'PF' : 'PJ';
    const allowedPerfis: PerfilComercial[] = [
      'comprador',
      'fornecedor',
      'anunciante',
      'empresa',
      'pessoa_fisica',
    ];
    const safePerfilComercial: PerfilComercial = allowedPerfis.includes(perfilComercial)
      ? perfilComercial
      : safeTipoPessoa === 'PF'
      ? 'pessoa_fisica'
      : 'empresa';

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';
    const cleanRazao = typeof razaoSocial === 'string' ? razaoSocial.trim() : '';
    const cleanFantasia = typeof nomeFantasia === 'string' ? nomeFantasia.trim() : '';
    const cleanCidade = typeof cidade === 'string' ? cidade.trim() : '';
    const cleanUf = typeof uf === 'string' ? uf.trim().toUpperCase().slice(0, 2) : 'SP';
    const cleanTelefone = typeof telefone === 'string' ? formatPhoneBr(telefone) : '';

    const validationReasons: ValidationReasonItem[] = [];

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      validationReasons.push({
        campo: 'E-mail de Acesso',
        motivo: 'Endereço de e-mail ausente ou em formato inválido.',
      });
    }

    const passwordCheck = validateStrongPassword(cleanPassword, {
      email: cleanEmail,
      cpf: cpf ? String(cpf) : undefined,
      cnpj: cnpj ? String(cnpj) : undefined,
    });
    if (!passwordCheck.valid) {
      for (const m of passwordCheck.motivos) {
        validationReasons.push({ campo: 'Senha de Acesso', motivo: m });
      }
    }

    if (cleanRazao.length < 3) {
      validationReasons.push({
        campo: safeTipoPessoa === 'PF' ? 'Nome Completo' : 'Razão Social',
        motivo:
          safeTipoPessoa === 'PF'
            ? 'Informe seu nome completo (mínimo 3 caracteres).'
            : 'Informe a Razão Social completa da empresa (mínimo 3 caracteres).',
      });
    }

    if (!cleanCidade || cleanUf.length !== 2) {
      validationReasons.push({
        campo: 'Cidade / UF',
        motivo: 'Informe Cidade e UF com 2 letras para logística FOB e emissão fiscal.',
      });
    }

    if (!aceitouTermos) {
      validationReasons.push({
        campo: 'Termos de Uso e Privacidade (LGPD)',
        motivo:
          'É obrigatório ler, validar e aceitar os Termos de Uso e a Política de Privacidade (LGPD) antes de concluir o cadastro.',
      });
    }

    let formattedCpf: string | null = null;
    let formattedCnpj: string | null = null;

    if (cpf && isSoleAdminCpf(String(cpf)) && !isSoleAdminEmail(cleanEmail)) {
      return NextResponse.json(
        {
          error: 'Este CPF é reservado exclusivamente ao Administrador Master autorizado.',
          motivos: [
            {
              campo: 'CPF',
              motivo: 'Este CPF pertence exclusivamente ao Administrador Master autorizado.',
            },
          ],
        },
        { status: 403 }
      );
    }

    if (safeTipoPessoa === 'PF') {
      if (!cpf || !isValidCpfDigits(String(cpf))) {
        validationReasons.push({
          campo: 'CPF do Titular',
          motivo: 'CPF ausente, incompleto ou com dígitos verificadores inválidos.',
        });
      } else {
        formattedCpf = formatCpf(String(cpf));
      }
    } else {
      if (!cnpj || !isValidCnpjDigits(String(cnpj))) {
        validationReasons.push({
          campo: 'CNPJ da Empresa',
          motivo: 'CNPJ ausente, incompleto ou com dígitos verificadores inválidos (módulo 11).',
        });
      } else {
        formattedCnpj = formatCnpj(String(cnpj));
      }
      if (cpf && String(cpf).trim()) {
        if (!isValidCpfDigits(String(cpf))) {
          validationReasons.push({
            campo: 'CPF do Responsável Legal',
            motivo: 'CPF informado para o responsável legal possui dígitos verificadores inválidos.',
          });
        } else {
          formattedCpf = formatCpf(String(cpf));
        }
      }
    }

    if (validationReasons.length > 0) {
      return NextResponse.json(
        {
          error: validationReasons[0].motivo,
          motivos: validationReasons,
        },
        { status: 400 }
      );
    }

    if (safeTipoPessoa === 'PJ' && formattedCnpj) {
      // Validação obrigatória na Receita Federal: bloqueia CNPJ BAIXADO, SUSPENSO, INAPTA, NULO ou inexistente
      const receitaOutcome = await consultCnpjReceitaFederal(formattedCnpj);
      if (!receitaOutcome.ok) {
        return NextResponse.json(
          {
            error: receitaOutcome.error,
            reason: receitaOutcome.reason,
            situacaoCadastral: receitaOutcome.data?.situacaoCadastral,
            motivos: receitaOutcome.motivos.map((m) => ({
              campo: 'Receita Federal (CNPJ)',
              motivo: m,
            })),
          },
          { status: receitaOutcome.httpStatus }
        );
      }
    }

    // Mapeia papel oficial no PostgreSQL ENUM ('comprador' | 'fornecedor')
    const resolvedRole: 'comprador' | 'fornecedor' =
      safePerfilComercial === 'fornecedor' ||
      safePerfilComercial === 'anunciante' ||
      ((safePerfilComercial === 'empresa' || safePerfilComercial === 'pessoa_fisica') &&
        rolePreferida === 'fornecedor')
        ? 'fornecedor'
        : 'comprador';

    const perfilLabels: Record<PerfilComercial, string> = {
      comprador: 'Comprador',
      fornecedor: 'Fornecedor',
      anunciante: 'Vendedor / Anunciante',
      empresa: 'Empresa (CNPJ)',
      pessoa_fisica: 'Pessoa Física (CPF)',
      admin: 'Administrador',
    };
    const perfilLabel = perfilLabels[safePerfilComercial];

    const metadataPayload = {
      role: resolvedRole,
      tipo_pessoa: safeTipoPessoa,
      perfil_comercial: safePerfilComercial,
      cpf: formattedCpf,
      cnpj: formattedCnpj,
      razao_social: cleanRazao.slice(0, 255),
      nome_fantasia: (cleanFantasia || cleanRazao).slice(0, 255),
      telefone: cleanTelefone || null,
      cidade: cleanCidade.slice(0, 100),
      uf: cleanUf,
      cep: typeof cep === 'string' ? cep.trim().slice(0, 10) : null,
      logradouro: typeof logradouro === 'string' ? logradouro.trim().slice(0, 255) : null,
      aceitou_termos: Boolean(aceitouTermos),
      aceitou_termos_em: aceitouTermos ? new Date().toISOString() : null,
    };

    let createdUserId: string | null = null;

    if (isSupabaseAdminConfigured) {
      const admin = createAdminSupabaseClient();

      // Verifica duplicidade de documento apenas dentro do mesmo perfil comercial (permite perfis independentes separados)
      if (formattedCnpj) {
        const { data: existingCnpj } = await admin
          .from('profiles')
          .select('id')
          .eq('cnpj', formattedCnpj)
          .eq('perfil_comercial', safePerfilComercial)
          .eq('is_demo', false)
          .maybeSingle();
        if (existingCnpj) {
          const msg = `Já existe uma conta cadastrada com este CNPJ no perfil ${perfilLabel}.`;
          return NextResponse.json(
            {
              error: msg,
              motivos: [
                { campo: 'CNPJ da Empresa', motivo: msg },
                {
                  campo: 'Perfis Independentes',
                  motivo:
                    'Você pode criar cadastros independentes em outro perfil (Comprador, Fornecedor ou Anunciante) utilizando um e-mail próprio de acesso.',
                },
              ],
            },
            { status: 409 }
          );
        }
      }
      if (formattedCpf && safeTipoPessoa === 'PF') {
        const { data: existingCpf } = await admin
          .from('profiles')
          .select('id')
          .eq('cpf', formattedCpf)
          .eq('perfil_comercial', safePerfilComercial)
          .eq('is_demo', false)
          .maybeSingle();
        if (existingCpf) {
          const msg = `Já existe uma conta cadastrada com este CPF no perfil ${perfilLabel}.`;
          return NextResponse.json(
            {
              error: msg,
              motivos: [
                { campo: 'CPF do Titular', motivo: msg },
                {
                  campo: 'Acesso',
                  motivo: 'Entre pela tela /login ou recupere sua senha em /recuperar-senha.',
                },
              ],
            },
            { status: 409 }
          );
        }
      }

      const { data: authData, error: authErr } = await admin.auth.admin.createUser({
        email: cleanEmail,
        password: cleanPassword,
        email_confirm: true,
        user_metadata: metadataPayload,
      });

      if (authErr || !authData.user) {
        const msg = authErr?.message?.toLowerCase() || '';
        if (msg.includes('already') || msg.includes('registered')) {
          return NextResponse.json(
            { error: 'Este e-mail já está cadastrado no Varejista Online.' },
            { status: 409 }
          );
        }
        return NextResponse.json(
          { error: authErr?.message || 'Não foi possível criar sua conta oficial.' },
          { status: 400 }
        );
      }

      createdUserId = authData.user.id;

      const profileInsert: Record<string, unknown> = {
        id: createdUserId,
        email: cleanEmail,
        role: resolvedRole,
        tipo_pessoa: safeTipoPessoa,
        perfil_comercial: safePerfilComercial,
        is_demo: false,
        cpf: formattedCpf,
        cnpj: formattedCnpj,
        razao_social: metadataPayload.razao_social,
        nome_fantasia: metadataPayload.nome_fantasia,
        telefone: metadataPayload.telefone,
        cidade: metadataPayload.cidade,
        uf: metadataPayload.uf,
        cep: metadataPayload.cep,
        logradouro: metadataPayload.logradouro,
        limite_credito_escrow: 0,
        status_aprovacao: 'em_analise',
      };

      let { data: profileRow, error: profileErr } = await admin
        .from('profiles')
        .upsert(profileInsert, { onConflict: 'id' })
        .select('*')
        .single();

      // Fallback caso as migrations 20261119000000 / 20261120000000 ainda não tenham sido aplicadas no DB
      if (profileErr && (profileErr.code === '42703' || profileErr.code === '23502')) {
        delete profileInsert.tipo_pessoa;
        delete profileInsert.perfil_comercial;
        delete profileInsert.is_demo;
        if (profileErr.message?.toLowerCase().includes('cpf')) {
          delete profileInsert.cpf;
        }
        if (!profileInsert.cnpj) {
          profileInsert.cnpj = formattedCpf || `PF-${createdUserId.slice(0, 10).toUpperCase()}`;
        }
        let retry = await admin
          .from('profiles')
          .upsert(profileInsert, { onConflict: 'id' })
          .select('*')
          .single();
        if (retry.error && (retry.error.code === '42703' || retry.error.code === '23502') && 'cpf' in profileInsert) {
          delete profileInsert.cpf;
          retry = await admin
            .from('profiles')
            .upsert(profileInsert, { onConflict: 'id' })
            .select('*')
            .single();
        }
        profileRow = retry.data;
        profileErr = retry.error;
      }

      if (profileErr || !profileRow) {
        return NextResponse.json(
          {
            error:
              profileErr?.message ||
              'Conta criada no Auth, mas houve erro ao inicializar perfil no banco.',
          },
          { status: 500 }
        );
      }

      // Log de auditoria WORM (não bloqueante)
      try {
        await admin.from('audit_worm_logs').insert({
          tipo_evento: 'cadastro_oficial_criado',
          protocolo: `CAD-${createdUserId.slice(0, 8).toUpperCase()}`,
          payload_json: {
            userId: createdUserId,
            role: resolvedRole,
            tipoPessoa: safeTipoPessoa,
            perfilComercial: safePerfilComercial,
            isDemo: false,
            ip: extractClientIp(req),
          },
          merkle_root_hash: buildAuditHash(createdUserId, 'cadastro_oficial_criado', {
            role: resolvedRole,
            tipoPessoa: safeTipoPessoa,
          }),
          responsavel_id: createdUserId,
        });
      } catch {
        // Ignora erro secundário de auditoria
      }

      const mappedProfile = mapDbProfileToUserProfile(profileRow as Record<string, unknown>);
      const redirectTo =
        resolvedRole === 'fornecedor'
          ? '/painel/fornecedor?env=original&welcome=1'
          : '/painel/comprador?env=original&welcome=1';

      return NextResponse.json(
        {
          message:
            'Cadastro oficial concluído com sucesso! Seu ambiente exclusivo está pronto para uso.',
          profile: mappedProfile,
          redirectTo,
          requiresEmailConfirmation: false,
        },
        { status: 201 }
      );
    }

    // Fallback sem service_role: pré-verifica disponibilidade por perfil antes do signUp para evitar erro opaco de trigger
    const supabase = createServerSupabaseClient();
    try {
      const { data: availability } = await supabase.rpc('check_cadastro_availability', {
        p_email: cleanEmail,
        p_cpf: formattedCpf,
        p_cnpj: formattedCnpj,
        p_perfil_comercial: safePerfilComercial,
      });

      if (availability && typeof availability === 'object') {
        const av = availability as {
          email_taken?: boolean;
          cnpj_taken_in_perfil?: boolean;
          cpf_taken_in_perfil?: boolean;
          admin_cpf_reserved?: boolean;
        };

        if (av.admin_cpf_reserved) {
          const msg = 'Este CPF é reservado exclusivamente ao Administrador Master autorizado.';
          return NextResponse.json(
            { error: msg, motivos: [{ campo: 'CPF', motivo: msg }] },
            { status: 403 }
          );
        }

        const conflicts: ValidationReasonItem[] = [];
        if (av.email_taken) {
          conflicts.push({
            campo: 'E-mail de Acesso',
            motivo:
              'Este e-mail já está em uso no sistema. Utilize um e-mail exclusivo para este perfil independente ou acesse /login.',
          });
        }
        if (av.cnpj_taken_in_perfil) {
          conflicts.push({
            campo: 'CNPJ da Empresa',
            motivo: `Este CNPJ já possui cadastro ativo no perfil ${perfilLabel}. Para atuar separadamente em outra categoria (Comprador, Fornecedor ou Anunciante), selecione o outro perfil com um e-mail próprio.`,
          });
        }
        if (av.cpf_taken_in_perfil && safeTipoPessoa === 'PF') {
          conflicts.push({
            campo: 'CPF do Titular',
            motivo: `Este CPF já possui cadastro ativo no perfil ${perfilLabel}. Entre em /login ou utilize outro perfil independente.`,
          });
        }

        if (conflicts.length > 0) {
          return NextResponse.json(
            { error: conflicts[0].motivo, motivos: conflicts },
            { status: 409 }
          );
        }
      }
    } catch {
      // Se a RPC ainda não existir em ambiente local, prossegue para o signUp normalmente
    }

    const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
      email: cleanEmail,
      password: cleanPassword,
      options: { data: metadataPayload },
    });

    if (signUpErr || !signUpData.user) {
      const translated = translateSignupError(signUpErr?.message);
      return NextResponse.json(
        { error: translated.message, motivos: translated.motivos },
        { status: translated.status }
      );
    }

    if (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0) {
      return NextResponse.json(
        {
          error:
            'Este e-mail já possui cadastro ativo no Supabase Auth. Entre pela tela /login (use a aba Admin Master com o CPF autorizado) ou redefina a senha em /recuperar-senha.',
        },
        { status: 409 }
      );
    }

    if (signUpData.session?.access_token) {
      const authedSupabase = createSupabaseJsClient(supabaseUrl, supabaseAnonKey, {
        global: {
          headers: {
            Authorization: `Bearer ${signUpData.session.access_token}`,
          },
        },
      });
      const profileFallback: Record<string, unknown> = {
        id: signUpData.user.id,
        email: cleanEmail,
        role: resolvedRole,
        tipo_pessoa: safeTipoPessoa,
        perfil_comercial: safePerfilComercial,
        is_demo: false,
        cpf: formattedCpf,
        cnpj: formattedCnpj,
        razao_social: metadataPayload.razao_social,
        nome_fantasia: metadataPayload.nome_fantasia,
        telefone: metadataPayload.telefone,
        cidade: metadataPayload.cidade,
        uf: metadataPayload.uf,
        cep: metadataPayload.cep,
        logradouro: metadataPayload.logradouro,
        limite_credito_escrow: 0,
        status_aprovacao: 'em_analise',
      };

      const { error: pErr } = await authedSupabase
        .from('profiles')
        .upsert(profileFallback, { onConflict: 'id' });
      if (pErr && (pErr.code === '42703' || pErr.code === '23502')) {
        delete profileFallback.tipo_pessoa;
        delete profileFallback.perfil_comercial;
        delete profileFallback.is_demo;
        if (pErr.message?.toLowerCase().includes('cpf')) {
          delete profileFallback.cpf;
        }
        if (!profileFallback.cnpj) {
          profileFallback.cnpj =
            formattedCpf || `PF-${signUpData.user.id.slice(0, 10).toUpperCase()}`;
        }
        const { error: retryErr } = await authedSupabase
          .from('profiles')
          .upsert(profileFallback, { onConflict: 'id' });
        if (retryErr && (retryErr.code === '42703' || retryErr.code === '23502') && 'cpf' in profileFallback) {
          delete profileFallback.cpf;
          await authedSupabase.from('profiles').upsert(profileFallback, { onConflict: 'id' });
        }
      }
    }

    const isAdminMasterEmail = isSoleAdminEmail(cleanEmail) && isSoleAdminCpf(formattedCpf || '');
    const redirectTo = isAdminMasterEmail
      ? '/painel/admin?env=original'
      : resolvedRole === 'fornecedor'
      ? '/painel/fornecedor?env=original&welcome=1'
      : '/painel/comprador?env=original&welcome=1';

    const requiresEmailConfirmation = !signUpData.session;

    return NextResponse.json(
      {
        message: requiresEmailConfirmation
          ? 'Cadastro criado! Confirme o link enviado ao seu e-mail para ativar sua sessão.'
          : 'Conta criada no Ambiente Original! Seu perfil oficial está ativo.',
        userId: signUpData.user.id,
        redirectTo,
        requiresEmailConfirmation,
        session: signUpData.session
          ? {
              access_token: signUpData.session.access_token,
              refresh_token: signUpData.session.refresh_token,
            }
          : null,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Erro em POST /api/auth/cadastro:', err);
    return NextResponse.json(
      { error: 'Erro interno ao processar cadastro oficial.' },
      { status: 500 }
    );
  }
}
