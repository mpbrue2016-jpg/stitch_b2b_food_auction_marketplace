import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateSplit, generateFinancialSummary } from '../src/lib/commission-engine.ts';
import { generatePixEmvPayload } from '../src/lib/pix-emv.ts';
import {
  buildHmacSha256Signature,
  buildSha256Hash,
  isValidCnpjDigits,
  isValidCpfDigits,
  safeCompareSecrets,
  verifyHmacSha256Webhook,
} from '../src/lib/security.ts';
import { createPixCharge } from '../src/lib/psp-provider.ts';
import { estimateB2BFreight } from '../src/lib/freight-calculator.ts';
import {
  isPrivateOrLocalHostname,
  sanitizeCest,
  sanitizeExternalImageUrl,
  sanitizeNcm,
  validateBarcodeInput,
} from '../src/lib/gtin.ts';
import { assertSoleAdminAuthRequest, isAuthorizedAdminProfile } from '../src/lib/auth-admin.ts';
import { resolveSupabasePublicEnv } from '../src/lib/supabase/config.ts';
import { validateDocumentInput } from '../src/lib/format.ts';
import { validateStrongPassword } from '../src/lib/password-policy.ts';
import { evaluateReceitaCnpjRecord, normalizeSituacaoCadastral } from '../src/lib/cnpj-receita.ts';
import { DEMO_AD_PRICING_PLANS, DEMO_PAID_ANNOUNCEMENTS } from '../src/lib/demo-data.ts';

test('commission-engine: calculateSplit calcula comissão, repasse líquido e taxa Escrow', () => {
  const res = calculateSplit(10000, 'leilao', 6, 15);
  assert.equal(res.valorBrutoTotal, 10000);
  assert.equal(res.percentualComissao, 6);
  assert.equal(res.valorComissaoPlataforma, 600);
  assert.equal(res.valorRepasseLiquidoFornecedor, 9400);
  assert.equal(res.taxaEscrowBancaria, 15);

  const zero = calculateSplit(0, 8.5);
  assert.equal(zero.valorComissaoPlataforma, 0);
  assert.equal(zero.taxaEscrowBancaria, 0);

  const clamped = calculateSplit(1000, 'leilao', 150, 0);
  assert.equal(clamped.percentualComissao, 100);
  assert.equal(clamped.valorRepasseLiquidoFornecedor, 0);
});

test('commission-engine: generateFinancialSummary consolida liquidações e custódia', () => {
  const summary = generateFinancialSummary([
    {
      id: '1',
      codigoPedido: 'PED-1',
      loteId: 'l1',
      tituloLote: 'Lote 1',
      compradorId: 'c1',
      compradorNome: 'Comprador 1',
      fornecedorId: 'f1',
      fornecedorNome: 'Fornecedor 1',
      valorTotalArremate: 10000,
      percentualComissao: 6,
      valorComissaoPlataforma: 600,
      valorRepasseLiquidoFornecedor: 9400,
      statusPagamento: 'repasse_liquidado_d0',
      statusLogistica: 'entregue',
      criadoEm: '2026-12-01T00:00:00Z',
    },
    {
      id: '2',
      codigoPedido: 'PED-2',
      loteId: 'l2',
      tituloLote: 'Lote 2',
      compradorId: 'c1',
      compradorNome: 'Comprador 1',
      fornecedorId: 'f1',
      fornecedorNome: 'Fornecedor 1',
      valorTotalArremate: 5000,
      percentualComissao: 10,
      valorComissaoPlataforma: 500,
      valorRepasseLiquidoFornecedor: 4500,
      statusPagamento: 'em_custodia_escrow',
      statusLogistica: 'agendamento_doca',
      criadoEm: '2026-12-02T00:00:00Z',
    },
  ]);

  assert.equal(summary.gmvTotalTransacionado, 10000);
  assert.equal(summary.receitaTotalComissoes, 600);
  assert.equal(summary.totalRepassesFornecedores, 9400);
  assert.equal(summary.totalEmCustodiaEscrow, 5000);
  assert.equal(summary.takeRateMedioEfetivo, 6);
  assert.equal(summary.quantidadeTransacoes, 1);
});

test('pix-emv: gera payload BR Code válido com CRC16 e rejeita chave vazia', () => {
  const payload = generatePixEmvPayload({
    amount: 1250.5,
    txid: 'VO123456789',
    pixKey: 'pix@varejistaonline.com.br',
    description: 'PED-2026-0001',
  });

  assert.ok(payload.startsWith('000201'));
  assert.ok(payload.includes('br.gov.bcb.pix'));
  assert.ok(payload.includes('5303986'));
  assert.ok(payload.includes('1250.50'));
  assert.match(payload, /6304[0-9A-F]{4}$/);

  assert.throws(() =>
    generatePixEmvPayload({ amount: 100, txid: 'VO1', pixKey: '   ' })
  );
});

test('security: valida CPF, CNPJ, hash SHA-256 e comparação constante', () => {
  assert.equal(isValidCnpjDigits('11.222.333/0001-81'), true);
  assert.equal(isValidCnpjDigits('11.222.333/0001-82'), false);
  assert.equal(isValidCnpjDigits('00.000.000/0000-00'), false);

  assert.equal(isValidCpfDigits('52998224725'), true);
  assert.equal(isValidCpfDigits('52998224724'), false);
  assert.equal(isValidCpfDigits('11111111111'), false);

  const h1 = buildSha256Hash('varejista-online');
  const h2 = buildSha256Hash('varejista-online');
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);

  assert.equal(safeCompareSecrets('segredo-123', 'segredo-123'), true);
  assert.equal(safeCompareSecrets('segredo-123', 'segredo-124'), false);
  assert.equal(safeCompareSecrets('abc', 'abcd'), false);
});

test('gtin: valida EAN-13 GS1, NCM/CEST e bloqueia URLs privadas/inseguras', () => {
  const ok = validateBarcodeInput('7891000100103');
  assert.equal(ok.valid, true);
  assert.equal(ok.format, 'EAN-13');
  assert.equal(ok.restrictedCirculation, false);

  const badDigit = validateBarcodeInput('7891000100104');
  assert.equal(badDigit.valid, false);

  const zeros = validateBarcodeInput('0000000000000');
  assert.equal(zeros.valid, false);

  assert.equal(sanitizeNcm('1006.30.21'), '10063021');
  assert.equal(sanitizeCest('17.099.00'), '1709900');

  assert.equal(isPrivateOrLocalHostname('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalHostname('192.168.1.10'), true);
  assert.equal(isPrivateOrLocalHostname('localhost'), true);
  assert.equal(isPrivateOrLocalHostname('cdn.supabase.co'), false);

  assert.equal(sanitizeExternalImageUrl('/images/lotes/lote-arroz-5kg.webp'), '/images/lotes/lote-arroz-5kg.webp');
  assert.equal(sanitizeExternalImageUrl('http://site.com/img.png'), undefined);
  assert.equal(sanitizeExternalImageUrl('https://127.0.0.1/img.png'), undefined);
  assert.equal(sanitizeExternalImageUrl('https://exemplo.supabase.co/storage/img.webp'), 'https://exemplo.supabase.co/storage/img.webp');
});

test('auth-admin: impede perfil demo ou role comum de obter privilégio administrativo', () => {
  assert.equal(
    isAuthorizedAdminProfile({
      role: 'admin',
      email: 'mpbrue2016@gmail.com',
      cpf: '115.670.258-54',
      isDemo: true,
    }),
    false
  );
  assert.equal(
    isAuthorizedAdminProfile({
      role: 'comprador',
      email: 'mpbrue2016@gmail.com',
      cpf: '115.670.258-54',
    }),
    false
  );
  assert.equal(
    assertSoleAdminAuthRequest({ email: 'outro@empresa.com', cpf: '52998224725' }).ok,
    false
  );
});

test('security: verifyHmacSha256Webhook valida assinatura, timestamp e bloqueia replay expirado', () => {
  const secret = 'whsec_teste_super_secreto_123';
  const rawBody = JSON.stringify({ txid: 'VO123', event: 'pix.confirmed', valor: 1500 });
  const nowSec = Math.floor(Date.now() / 1000);
  const sig = buildHmacSha256Signature(`${nowSec}.${rawBody}`, secret);

  const valid = verifyHmacSha256Webhook({
    rawBody,
    signatureHeader: `sha256=${sig}`,
    secret,
    timestampHeader: String(nowSec),
  });
  assert.equal(valid.ok, true);

  const tampered = verifyHmacSha256Webhook({
    rawBody: rawBody.replace('1500', '1'),
    signatureHeader: `sha256=${sig}`,
    secret,
    timestampHeader: String(nowSec),
  });
  assert.equal(tampered.ok, false);

  const expiredTs = nowSec - 600;
  const expiredSig = buildHmacSha256Signature(`${expiredTs}.${rawBody}`, secret);
  const expired = verifyHmacSha256Webhook({
    rawBody,
    signatureHeader: expiredSig,
    secret,
    timestampHeader: String(expiredTs),
    maxSkewSeconds: 300,
  });
  assert.equal(expired.ok, false);
});

test('psp-provider: createPixCharge gera cobrança static_emv com expiração quando PSP externo não está ativo', async () => {
  const prevKey = process.env.PIX_ESCROW_KEY;
  const prevProvider = process.env.PSP_PROVIDER;
  process.env.PIX_ESCROW_KEY = 'pix@varejistaonline.com.br';
  process.env.PSP_PROVIDER = 'static_emv';

  try {
    const charge = await createPixCharge({
      amount: 2500,
      txid: 'VO987654321',
      description: 'PED-2026-100',
      orderCode: 'PED-2026-100',
      buyerId: 'buyer-1',
      supplierId: 'sup-1',
      commissionAmount: 150,
      supplierNetAmount: 2350,
    });
    assert.equal(charge.provider, 'static_emv');
    assert.equal(charge.isDynamicPsp, false);
    assert.ok(charge.pixCopiaCola.startsWith('000201'));
    assert.ok(new Date(charge.expiresAt).getTime() > Date.now());
  } finally {
    if (prevKey === undefined) delete process.env.PIX_ESCROW_KEY;
    else process.env.PIX_ESCROW_KEY = prevKey;
    if (prevProvider === undefined) delete process.env.PSP_PROVIDER;
    else process.env.PSP_PROVIDER = prevProvider;
  }
});

test('freight-calculator: estimateB2BFreight calcula opções FOB, CIF fracionado e lotação', () => {
  const dry = estimateB2BFreight({
    ufOrigem: 'SP',
    ufDestino: 'MG',
    paletes: 4,
    caixas: 160,
    refrigerado: false,
  });
  assert.equal(dry.opcoes.length, 3);
  assert.equal(dry.opcoes[0].modalidade, 'FOB');
  assert.equal(dry.opcoes[0].valorEstimado, 0);
  assert.ok(dry.opcoes[1].valorEstimado > 0);
  assert.ok(dry.opcoes[2].valorEstimado > 0);

  const cold = estimateB2BFreight({
    ufOrigem: 'SP',
    ufDestino: 'MG',
    paletes: 4,
    caixas: 160,
    refrigerado: true,
  });
  assert.ok(cold.opcoes[1].valorEstimado > dry.opcoes[1].valorEstimado);
});

test('supabase-config: resolveSupabasePublicEnv reconhece variáveis padrão e aliases da hospedagem', () => {
  const keys = [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY',
    'SUPABASE_ANON_KEY',
  ] as const;
  const backup = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

  try {
    for (const k of keys) delete process.env[k];
    assert.equal(resolveSupabasePublicEnv().configured, false);

    process.env.SUPABASE_URL = ' "https://projeto-real-teste.supabase.co/" '.trim();
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY = '"sb_publishable_abcdefghijklmnopqrstuvwxyz12345"';
    const resolved = resolveSupabasePublicEnv();
    assert.equal(resolved.configured, true);
    assert.equal(resolved.url, 'https://projeto-real-teste.supabase.co');
    assert.deepEqual(resolved.missing, []);
    if (resolved.configured) assert.ok(true);
  } finally {
    for (const k of keys) {
      if (backup[k] === undefined) delete process.env[k];
      else process.env[k] = backup[k];
    }
  }
});

test('format: validateDocumentInput valida CPF e CNPJ em tempo real e bloqueia dígitos inválidos', () => {
  const cpfOk = validateDocumentInput('52998224725', 'cpf');
  assert.equal(cpfOk.kind, 'cpf');
  assert.equal(cpfOk.valid, true);
  assert.equal(cpfOk.formatted, '529.982.247-25');

  const cpfBad = validateDocumentInput('11111111111', 'cpf');
  assert.equal(cpfBad.valid, false);

  const cnpjOk = validateDocumentInput('11222333000181', 'auto');
  assert.equal(cnpjOk.kind, 'cnpj');
  assert.equal(cnpjOk.valid, true);
  assert.equal(cnpjOk.formatted, '11.222.333/0001-81');

  const cnpjBad = validateDocumentInput('11222333000182', 'auto');
  assert.equal(cnpjBad.kind, 'cnpj');
  assert.equal(cnpjBad.valid, false);

  const incomplete = validateDocumentInput('529982', 'auto');
  assert.equal(incomplete.kind, 'incomplete');
  assert.equal(incomplete.valid, false);
});

test('password-policy: rejeita senhas fracas, sequências e dados pessoais; exige complexidade forte', () => {
  assert.equal(validateStrongPassword('123456').valid, false);
  assert.equal(validateStrongPassword('12345678').valid, false);
  assert.equal(validateStrongPassword('abcdefgh').valid, false);
  assert.equal(validateStrongPassword('SemSimbolo1').valid, false);
  assert.equal(validateStrongPassword('semmaiuscula1!').valid, false);
  assert.equal(validateStrongPassword('SEMMINUSCULA1!').valid, false);
  assert.equal(validateStrongPassword('SemNumero!@').valid, false);
  assert.equal(validateStrongPassword('Com Espaco1!').valid, false);
  assert.equal(validateStrongPassword('Abcd12345!@').valid, false);
  assert.equal(
    validateStrongPassword('Mercadao#10', { email: 'mercadao@empresa.com.br' }).valid,
    false
  );
  assert.equal(
    validateStrongPassword('B2B@52998224', { cpf: '529.982.247-25' }).valid,
    false
  );

  const ok = validateStrongPassword('Varejista#2026', {
    email: 'compras@mercado.com.br',
    cnpj: '11.222.333/0001-81',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.motivos.length, 0);
  assert.ok(ok.score >= 3);

  const weakMulti = validateStrongPassword('abc');
  assert.equal(weakMulti.valid, false);
  assert.ok(weakMulti.motivos.length >= 4);
});

test('cnpj-receita: aprova apenas CNPJ ATIVO e bloqueia BAIXADA, SUSPENSA, INAPTA, NULA ou desconhecida', () => {
  assert.equal(normalizeSituacaoCadastral(null, 2), 'ATIVA');
  assert.equal(normalizeSituacaoCadastral(null, 8), 'BAIXADA');
  assert.equal(normalizeSituacaoCadastral(null, null), 'DESCONHECIDA');

  for (const irregular of ['BAIXADA', 'SUSPENSA', 'INAPTA', 'NULA', 'DESCONHECIDA']) {
    const blocked = evaluateReceitaCnpjRecord({
      source: 'receita_federal_brasilapi',
      cnpj: '11222333000181',
      razaoSocial: 'EMPRESA TESTE LTDA',
      nomeFantasia: 'EMPRESA TESTE',
      cnae: '4711-3/02',
      cidade: 'São Paulo',
      uf: 'SP',
      situacaoCadastral: irregular,
      motivoSituacao: 'EXTINCAO POR ENCERRAMENTO',
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.reason, 'inactive_status');
      assert.equal(blocked.httpStatus, 422);
      assert.equal(blocked.data?.verified, false);
    }
  }

  const active = evaluateReceitaCnpjRecord({
    source: 'receita_federal_brasilapi',
    cnpj: '06990590000123',
    razaoSocial: 'EMPRESA ATIVA LTDA',
    nomeFantasia: 'EMPRESA ATIVA',
    cnae: '4711-3/02',
    cidade: 'São Paulo',
    uf: 'SP',
    situacaoCadastral: 'Ativa',
  });
  assert.equal(active.ok, true);
  if (active.ok) {
    assert.equal(active.data.verified, true);
    assert.equal(active.data.situacaoCadastral, 'ATIVA');
  }
});

test('anuncios-pagos: tabela de preços cobre produtos e serviços e gera PIX direto ao Marketplace', () => {
  assert.ok(DEMO_AD_PRICING_PLANS.length >= 4);
  const targets = new Set(DEMO_AD_PRICING_PLANS.map((p) => p.tipoAlvo));
  assert.equal(targets.has('produto'), true);
  assert.equal(targets.has('servico'), true);
  assert.equal(targets.has('ambos'), true);

  for (const plan of DEMO_AD_PRICING_PLANS) {
    assert.ok(plan.preco > 0);
    assert.ok(plan.duracaoDias >= 7);
    const pix = generatePixEmvPayload({
      amount: plan.preco,
      txid: 'ANU20260001',
      pixKey: 'marketplace@varejistaonline.com.br',
      description: `ANUNCIO ${plan.slug}`,
      merchantName: 'VAREJISTA ONLINE MKT',
    });
    assert.ok(pix.startsWith('000201'));
    assert.ok(pix.includes('br.gov.bcb.pix'));
    assert.ok(pix.includes('marketplace@varejistaonline.com.br'));
  }

  const tiposDemo = new Set(DEMO_PAID_ANNOUNCEMENTS.map((a) => a.tipo));
  assert.equal(tiposDemo.has('produto'), true);
  assert.equal(tiposDemo.has('servico'), true);
});
