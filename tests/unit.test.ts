import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateSplit, generateFinancialSummary } from '../src/lib/commission-engine.ts';
import { generatePixEmvPayload } from '../src/lib/pix-emv.ts';
import {
  buildSha256Hash,
  isValidCnpjDigits,
  isValidCpfDigits,
  safeCompareSecrets,
} from '../src/lib/security.ts';
import {
  isPrivateOrLocalHostname,
  sanitizeCest,
  sanitizeExternalImageUrl,
  sanitizeNcm,
  validateBarcodeInput,
} from '../src/lib/gtin.ts';
import { assertSoleAdminAuthRequest, isAuthorizedAdminProfile } from '../src/lib/auth-admin.ts';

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
