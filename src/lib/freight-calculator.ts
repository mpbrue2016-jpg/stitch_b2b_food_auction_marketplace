export interface FreightEstimateInput {
  ufOrigem: string;
  ufDestino: string;
  paletes: number;
  caixas?: number;
  pesoKg?: number;
  refrigerado?: boolean;
  modalidade?: 'CIF_FRACIONADO' | 'CIF_LOTACAO' | 'FOB';
}

export interface FreightQuoteOption {
  modalidade: 'FOB' | 'CIF_FRACIONADO' | 'CIF_LOTACAO';
  titulo: string;
  valorEstimado: number;
  prazoDiasUteis: string;
  observacao: string;
}

const REGION_BY_UF: Record<string, 'SE' | 'S' | 'CO' | 'NE' | 'N'> = {
  SP: 'SE',
  RJ: 'SE',
  MG: 'SE',
  ES: 'SE',
  PR: 'S',
  SC: 'S',
  RS: 'S',
  DF: 'CO',
  GO: 'CO',
  MT: 'CO',
  MS: 'CO',
  BA: 'NE',
  PE: 'NE',
  CE: 'NE',
  RN: 'NE',
  PB: 'NE',
  AL: 'NE',
  SE: 'NE',
  MA: 'NE',
  PI: 'NE',
  PA: 'N',
  AM: 'N',
  RO: 'N',
  AC: 'N',
  AP: 'N',
  RR: 'N',
  TO: 'N',
};

function getRouteFactor(ufOrigem: string, ufDestino: string): {
  distanceFactor: number;
  daysMin: number;
  daysMax: number;
} {
  const o = ufOrigem.trim().toUpperCase();
  const d = ufDestino.trim().toUpperCase();

  if (o === d) {
    return { distanceFactor: 1.0, daysMin: 1, daysMax: 2 };
  }

  const regO = REGION_BY_UF[o] || 'SE';
  const regD = REGION_BY_UF[d] || 'SE';

  if (regO === regD) {
    return { distanceFactor: 1.45, daysMin: 2, daysMax: 4 };
  }

  const pair = [regO, regD].sort().join('-');
  if (pair === 'S-SE' || pair === 'CO-SE' || pair === 'CO-S') {
    return { distanceFactor: 1.9, daysMin: 3, daysMax: 6 };
  }
  if (pair.includes('NE')) {
    return { distanceFactor: 2.55, daysMin: 5, daysMax: 9 };
  }
  return { distanceFactor: 3.1, daysMin: 7, daysMax: 12 };
}

export function estimateB2BFreight(input: FreightEstimateInput): {
  pesoConsideradoKg: number;
  fatorRota: number;
  opcoes: FreightQuoteOption[];
} {
  const paletes = Math.max(1, Math.min(32, Math.round(Number(input.paletes || 1))));
  const caixas = Math.max(1, Math.round(Number(input.caixas || paletes * 40)));
  const estimatedWeight = input.pesoKg && input.pesoKg > 0 ? input.pesoKg : Math.max(caixas * 12, paletes * 550);
  const pesoConsideradoKg = Math.round(estimatedWeight);

  const { distanceFactor, daysMin, daysMax } = getRouteFactor(input.ufOrigem, input.ufDestino);
  const coldMultiplier = input.refrigerado ? 1.28 : 1.0;

  const baseFracionado = (180 + paletes * 145 + pesoConsideradoKg * 0.14) * distanceFactor * coldMultiplier;
  const valorFracionado = Number(baseFracionado.toFixed(2));

  const baseLotacao = (1450 + paletes * 95) * distanceFactor * coldMultiplier;
  const valorLotacao = Number(baseLotacao.toFixed(2));

  const opcoes: FreightQuoteOption[] = [
    {
      modalidade: 'FOB',
      titulo: 'Retirada FOB na Doca do CD (Frota Própria)',
      valorEstimado: 0,
      prazoDiasUteis: 'Agendamento 48h',
      observacao: 'Sem custo de frete pela plataforma; motorista e placa informados em /pedidos.',
    },
    {
      modalidade: 'CIF_FRACIONADO',
      titulo: `CIF Transportadora Fracionada (${paletes} palete${paletes > 1 ? 's' : ''})`,
      valorEstimado: valorFracionado,
      prazoDiasUteis: `${daysMin} a ${daysMax} dias úteis`,
      observacao: input.refrigerado
        ? 'Inclui acréscimo de cadeia fria refrigerada.'
        : 'Carga seca paletizada PBR.',
    },
    {
      modalidade: 'CIF_LOTACAO',
      titulo: 'CIF Carga Fechada / Truck Dedicado',
      valorEstimado: valorLotacao,
      prazoDiasUteis: `${Math.max(1, daysMin - 1)} a ${Math.max(2, daysMax - 1)} dias úteis`,
      observacao: 'Recomendado acima de 10 paletes para menor custo unitário por caixa.',
    },
  ];

  return {
    pesoConsideradoKg,
    fatorRota: distanceFactor,
    opcoes,
  };
}
