import { isValidCnpjDigits } from './format.ts';

export type ReceitaSituacaoStatus =
  | 'ATIVA'
  | 'BAIXADA'
  | 'SUSPENSA'
  | 'INAPTA'
  | 'NULA'
  | 'DESCONHECIDA'
  | string;

export interface ReceitaCnpjData {
  source:
    | 'receita_federal_brasilapi'
    | 'receita_federal_minhareceita'
    | 'receita_federal_cnpjws'
    | 'receita_federal_receitaws';
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnae: string;
  cidade: string;
  uf: string;
  cep?: string;
  logradouro?: string;
  situacaoCadastral: ReceitaSituacaoStatus;
  motivoSituacao?: string;
  dataSituacao?: string;
  verified: boolean;
  active: boolean;
}

export type ReceitaCnpjLookupOutcome =
  | {
      ok: true;
      data: ReceitaCnpjData;
    }
  | {
      ok: false;
      reason: 'invalid_digits' | 'not_found' | 'inactive_status' | 'unavailable';
      httpStatus: 400 | 404 | 422 | 503;
      error: string;
      motivos: string[];
      data?: ReceitaCnpjData;
    };

const RF_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'VarejistaOnline-B2B/1.0 (+https://varejistaonline.vercel.app)',
};

const SITUACAO_CODE_MAP: Record<number, ReceitaSituacaoStatus> = {
  1: 'NULA',
  2: 'ATIVA',
  3: 'SUSPENSA',
  4: 'INAPTA',
  8: 'BAIXADA',
};

export function normalizeSituacaoCadastral(
  rawText?: string | null,
  numericCode?: number | string | null
): ReceitaSituacaoStatus {
  const cleaned = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

  if (cleaned) {
    if (cleaned === 'ATIVA' || cleaned.startsWith('ATIVA')) return 'ATIVA';
    if (cleaned.includes('BAIXAD')) return 'BAIXADA';
    if (cleaned.includes('SUSPENS')) return 'SUSPENSA';
    if (cleaned.includes('INAPT')) return 'INAPTA';
    if (cleaned.includes('NULA')) return 'NULA';
    return cleaned;
  }

  const parsedCode = Number(numericCode);
  if (Number.isFinite(parsedCode) && parsedCode in SITUACAO_CODE_MAP) {
    return SITUACAO_CODE_MAP[parsedCode];
  }

  return 'DESCONHECIDA';
}

export function evaluateReceitaCnpjRecord(record: Omit<ReceitaCnpjData, 'verified' | 'active'>): ReceitaCnpjLookupOutcome {
  const situacao = normalizeSituacaoCadastral(record.situacaoCadastral);
  const isAtiva = situacao === 'ATIVA';
  const normalizedData: ReceitaCnpjData = {
    ...record,
    situacaoCadastral: situacao,
    verified: isAtiva,
    active: isAtiva,
  };

  if (!isAtiva) {
    const motivo = record.motivoSituacao ? ` Motivo RFB: ${record.motivoSituacao}.` : '';
    const dataInfo = record.dataSituacao ? ` (em ${record.dataSituacao})` : '';
    const motivos = [
      `Situação cadastral na Receita Federal: ${situacao}${dataInfo}.`,
      record.motivoSituacao
        ? `Motivo oficial registrado na Receita Federal: ${record.motivoSituacao}.`
        : 'Motivo oficial: empresa sem situação ATIVA na base da Receita Federal.',
      ...(record.razaoSocial ? [`Razão social retornada: ${record.razaoSocial}.`] : []),
      'Regra de compliance B2B: apenas CNPJs com situação cadastral ATIVA podem se cadastrar e transacionar.',
    ];
    return {
      ok: false,
      reason: 'inactive_status',
      httpStatus: 422,
      error: `CNPJ bloqueado para cadastro: situação "${situacao}" na Receita Federal${dataInfo}.${motivo} Apenas empresas com situação cadastral ATIVA podem operar no Varejista Online.`,
      motivos,
      data: normalizedData,
    };
  }

  return {
    ok: true,
    data: normalizedData,
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: RF_HEADERS,
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseBrasilApiLike(
  data: Record<string, unknown>,
  digits: string,
  source: 'receita_federal_brasilapi' | 'receita_federal_minhareceita'
): ReceitaCnpjLookupOutcome {
  const situacao = normalizeSituacaoCadastral(
    typeof data.descricao_situacao_cadastral === 'string' ? data.descricao_situacao_cadastral : null,
    typeof data.situacao_cadastral === 'number' || typeof data.situacao_cadastral === 'string'
      ? data.situacao_cadastral
      : null
  );

  const motivo =
    typeof data.descricao_motivo_situacao_cadastral === 'string'
      ? data.descricao_motivo_situacao_cadastral.trim()
      : '';
  const dataSituacao =
    typeof data.data_situacao_cadastral === 'string' ? data.data_situacao_cadastral.trim() : '';

  return evaluateReceitaCnpjRecord({
    source,
    cnpj: digits,
    razaoSocial: String(data.razao_social || '').trim(),
    nomeFantasia: String(data.nome_fantasia || data.razao_social || '').trim(),
    cnae:
      data.cnae_fiscal && data.cnae_fiscal_descricao
        ? `${data.cnae_fiscal} - ${data.cnae_fiscal_descricao}`
        : '',
    cidade: String(data.municipio || '').trim(),
    uf: String(data.uf || '').trim().toUpperCase(),
    cep: data.cep ? String(data.cep).replace(/\D/g, '') : undefined,
    logradouro: data.logradouro ? String(data.logradouro).trim() : undefined,
    situacaoCadastral: situacao,
    motivoSituacao: motivo || undefined,
    dataSituacao: dataSituacao || undefined,
  });
}

export async function consultCnpjReceitaFederal(rawCnpj: string): Promise<ReceitaCnpjLookupOutcome> {
  const digits = String(rawCnpj || '').replace(/\D/g, '');
  if (digits.length !== 14) {
    return {
      ok: false,
      reason: 'invalid_digits',
      httpStatus: 400,
      error: 'CNPJ incompleto. Informe os 14 dígitos para consulta na Receita Federal.',
      motivos: [
        `Foram informados apenas ${digits.length} de 14 dígitos numéricos obrigatórios.`,
      ],
    };
  }

  if (!isValidCnpjDigits(digits)) {
    return {
      ok: false,
      reason: 'invalid_digits',
      httpStatus: 400,
      error: 'Dígito verificador de CNPJ inválido. Verifique os números digitados.',
      motivos: [
        'Os dois últimos dígitos verificadores (DV) não conferem com o algoritmo oficial da Receita Federal (módulo 11) ou são sequências repetidas.',
      ],
    };
  }

  let confirmedNotFound = false;

  // 1. BrasilAPI
  try {
    const res = await fetchJsonWithTimeout(`https://brasilapi.com.br/api/cnpj/v1/${digits}`);
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      return parseBrasilApiLike(json, digits, 'receita_federal_brasilapi');
    }
    if (res.status === 404) confirmedNotFound = true;
  } catch {
    // Fallback para próximos provedores oficiais
  }

  // 2. MinhaReceita (espelho RFB independente)
  try {
    const res = await fetchJsonWithTimeout(`https://minhareceita.org/${digits}`);
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      return parseBrasilApiLike(json, digits, 'receita_federal_minhareceita');
    }
    if (res.status === 404) confirmedNotFound = true;
  } catch {
    // Fallback
  }

  // 3. CNPJ.ws (Receita Federal)
  try {
    const res = await fetchJsonWithTimeout(`https://publica.cnpj.ws/cnpj/${digits}`);
    if (res.ok) {
      const json = (await res.json()) as {
        razao_social?: string;
        estabelecimento?: {
          nome_fantasia?: string;
          situacao_cadastral?: string;
          data_situacao_cadastral?: string;
          motivo_situacao_cadastral?: { descricao?: string } | null;
          atividade_principal?: { id?: string; descricao?: string } | null;
          cidade?: { nome?: string } | null;
          estado?: { sigla?: string } | null;
          cep?: string;
          logradouro?: string;
        };
      };
      const est = json.estabelecimento || {};
      const situacao = normalizeSituacaoCadastral(est.situacao_cadastral);
      return evaluateReceitaCnpjRecord({
        source: 'receita_federal_cnpjws',
        cnpj: digits,
        razaoSocial: String(json.razao_social || '').trim(),
        nomeFantasia: String(est.nome_fantasia || json.razao_social || '').trim(),
        cnae:
          est.atividade_principal?.id && est.atividade_principal?.descricao
            ? `${est.atividade_principal.id} - ${est.atividade_principal.descricao}`
            : '',
        cidade: String(est.cidade?.nome || '').trim(),
        uf: String(est.estado?.sigla || '').trim().toUpperCase(),
        cep: est.cep ? String(est.cep).replace(/\D/g, '') : undefined,
        logradouro: est.logradouro ? String(est.logradouro).trim() : undefined,
        situacaoCadastral: situacao,
        motivoSituacao: est.motivo_situacao_cadastral?.descricao || undefined,
        dataSituacao: est.data_situacao_cadastral || undefined,
      });
    }
    if (res.status === 404) confirmedNotFound = true;
  } catch {
    // Fallback
  }

  // 4. ReceitaWS
  try {
    const res = await fetchJsonWithTimeout(`https://www.receitaws.com.br/v1/cnpj/${digits}`);
    if (res.ok) {
      const data = (await res.json()) as {
        status?: string;
        message?: string;
        situacao?: string;
        motivo_situacao?: string;
        data_situacao?: string;
        nome?: string;
        fantasia?: string;
        municipio?: string;
        uf?: string;
        cep?: string;
        logradouro?: string;
        atividade_principal?: Array<{ code?: string; text?: string }>;
      };
      if (data.status === 'ERROR') {
        const msg = String(data.message || '').toLowerCase();
        if (msg.includes('inval') || msg.includes('nao') || msg.includes('não') || msg.includes('not found')) {
          return {
            ok: false,
            reason: 'not_found',
            httpStatus: 404,
            error: data.message || 'CNPJ não localizado na base oficial da Receita Federal.',
            motivos: [
              data.message || 'CNPJ não encontrado nos registros públicos da Receita Federal.',
              'Verifique se o número foi digitado corretamente ou se o CNPJ acabou de ser constituído.',
            ],
          };
        }
      } else {
        const primaryActivity = Array.isArray(data.atividade_principal)
          ? data.atividade_principal[0]
          : null;
        const situacao = normalizeSituacaoCadastral(data.situacao);
        return evaluateReceitaCnpjRecord({
          source: 'receita_federal_receitaws',
          cnpj: digits,
          razaoSocial: String(data.nome || '').trim(),
          nomeFantasia: String(data.fantasia || data.nome || '').trim(),
          cnae: primaryActivity?.code ? `${primaryActivity.code} - ${primaryActivity.text || ''}` : '',
          cidade: String(data.municipio || '').trim(),
          uf: String(data.uf || '').trim().toUpperCase(),
          cep: data.cep ? String(data.cep).replace(/\D/g, '') : undefined,
          logradouro: data.logradouro ? String(data.logradouro).trim() : undefined,
          situacaoCadastral: situacao,
          motivoSituacao: data.motivo_situacao || undefined,
          dataSituacao: data.data_situacao || undefined,
        });
      }
    }
    if (res.status === 404) confirmedNotFound = true;
  } catch {
    // Todos os provedores indisponíveis
  }

  if (confirmedNotFound) {
    return {
      ok: false,
      reason: 'not_found',
      httpStatus: 404,
      error: 'CNPJ não encontrado na base oficial da Receita Federal.',
      motivos: [
        'Nenhuma inscrição empresarial foi encontrada com estes 14 dígitos na Receita Federal.',
        'Confira a numeração no Cartão CNPJ antes de prosseguir.',
      ],
    };
  }

  return {
    ok: false,
    reason: 'unavailable',
    httpStatus: 503,
    error:
      'Consulta cadastral na Receita Federal temporariamente indisponível. Aguarde alguns segundos e tente novamente.',
    motivos: [
      'Os provedores públicos de consulta à Receita Federal (BrasilAPI, MinhaReceita, CNPJ.ws e ReceitaWS) não responderam dentro do tempo limite.',
      'Por segurança, o cadastro empresarial não é liberado sem confirmação prévia de CNPJ ATIVO.',
    ],
  };
}
