import type { EscrowOrder } from './types';

export interface SplitCalculationResult {
  valorBrutoTotal: number;
  percentualComissao: number;
  valorComissaoPlataforma: number;
  valorRepasseLiquidoFornecedor: number;
  taxaEscrowBancaria: number;
  valorDisponivelCustodia: number;
}

/**
 * Calculates an estimate using the commission rate loaded from the database or passed parameters.
 * Accepts either calculateSplit(amount, rate) or calculateSplit(amount, slug, rate).
 */
export function calculateSplit(
  valorTotalArremate: number,
  tipoNegociacaoOrTaxa: string | number = 0,
  taxaCustomizada?: number,
  taxaEscrowFixa: number = 15.0
): SplitCalculationResult {
  let percentual: number | undefined;

  if (typeof tipoNegociacaoOrTaxa === 'number') {
    percentual = tipoNegociacaoOrTaxa;
  } else {
    percentual = taxaCustomizada;
  }

  if (percentual === undefined || !Number.isFinite(percentual)) {
    percentual = 6.0;
  }

  percentual = Math.max(0, Math.min(100, percentual));
  const safeEscrowFee =
    Number.isFinite(taxaEscrowFixa) && taxaEscrowFixa >= 0 ? Number(taxaEscrowFixa.toFixed(2)) : 15.0;

  const valorComissaoPlataforma = Number(((valorTotalArremate * percentual) / 100).toFixed(2));
  const taxaEscrowBancaria = valorTotalArremate > 0 ? safeEscrowFee : 0;
  const valorRepasseLiquidoFornecedor = Number(
    (valorTotalArremate - valorComissaoPlataforma).toFixed(2)
  );

  return {
    valorBrutoTotal: valorTotalArremate,
    percentualComissao: percentual,
    valorComissaoPlataforma,
    valorRepasseLiquidoFornecedor,
    taxaEscrowBancaria,
    valorDisponivelCustodia: valorTotalArremate,
  };
}

export interface FinancialReportSummary {
  gmvTotalTransacionado: number;
  receitaTotalComissoes: number;
  totalRepassesFornecedores: number;
  totalEmCustodiaEscrow: number;
  takeRateMedioEfetivo: number;
  quantidadeTransacoes: number;
}

export function generateFinancialSummary(orders: EscrowOrder[]): FinancialReportSummary {
  const settledOrders = orders.filter((o) => o.statusPagamento === 'repasse_liquidado_d0');
  const gmv = settledOrders.reduce((acc, o) => acc + o.valorTotalArremate, 0);
  const receita = settledOrders.reduce((acc, o) => acc + o.valorComissaoPlataforma, 0);
  const repasses = settledOrders.reduce((acc, o) => acc + o.valorRepasseLiquidoFornecedor, 0);
  const emCustodia = orders
    .filter((o) => o.statusPagamento === 'em_custodia_escrow' || o.statusPagamento === 'em_disputa')
    .reduce((acc, o) => acc + o.valorTotalArremate, 0);

  const takeRateMedio = gmv > 0 ? Number(((receita / gmv) * 100).toFixed(2)) : 0;

  return {
    gmvTotalTransacionado: gmv,
    receitaTotalComissoes: receita,
    totalRepassesFornecedores: repasses,
    totalEmCustodiaEscrow: emCustodia,
    takeRateMedioEfetivo: takeRateMedio,
    quantidadeTransacoes: settledOrders.length,
  };
}
