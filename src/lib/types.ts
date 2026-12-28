export type UserRole = 'comprador' | 'fornecedor' | 'admin';

export type TipoPessoa = 'PF' | 'PJ';

export type PerfilComercial =
  | 'comprador'
  | 'fornecedor'
  | 'anunciante'
  | 'empresa'
  | 'pessoa_fisica'
  | 'admin';

export type PlatformEnvironment = 'modelo' | 'original';

export interface UserProfile {
  id: string;
  email: string;
  role: UserRole;
  tipoPessoa?: TipoPessoa;
  perfilComercial?: PerfilComercial;
  isDemo?: boolean;
  cnpj: string;
  cpf?: string;
  razaoSocial: string;
  nomeFantasia: string;
  inscricaoEstadual?: string;
  telefone?: string;
  endereco?: {
    cidade: string;
    uf: string;
    cep: string;
    logradouro: string;
  };
  limiteCreditoEscrow: number;
  statusAprovacao: 'aprovado' | 'em_analise' | 'pendente' | 'suspenso' | 'rejeitado';
  dataCadastro: string;
}

export interface ProductSubcategory {
  id: string;
  categoryId: string;
  nome: string;
  slug: string;
  icone: string;
  descricao?: string;
}

export interface ProductCategory {
  id: string;
  nome: string;
  slug: string;
  icone: string;
  totalLotes: number;
  isDemo?: boolean;
  subcategorias?: ProductSubcategory[];
}

export type ShelfLifeStatus = 'longa' | 'atencao' | 'giro_rapido' | 'critica';

export interface ProductBatch {
  id: string;
  fornecedorId?: string;
  sku: string;
  titulo: string;
  descricao: string;
  marca: string;
  fabricante: string;
  origem: string;
  categoriaId: string;
  gtinEan: string;
  dun14: string;
  imagemUrl: string;
  embalagem: string; // Ex: "Caixa c/ 20 un de 900ml"
  unidadesPorEmbalagem: number;
  totalCaixas: number;
  totalUnidades: number;
  paletes: number;
  dataValidade: string;
  diasRestantesValidade: number;
  statusShelfLife: ShelfLifeStatus;
  laudoSanitarioAnvisa: boolean;
  statusFiscal: 'homologado' | 'em_analise';
  precoReferenciaMercado: number;
  peso?: string;
  ncm?: string;
  cest?: string;
  origemDadosGtin?: string;
  isDemo?: boolean;
}

export type AuctionStatus = 'ativo' | 'reta_final' | 'encerrado' | 'homologado' | 'cancelado';

export interface AuctionLot {
  id: string;
  codigoLote: string;
  produto: ProductBatch;
  tipoVenda: 'leilao' | 'venda_direta' | 'giro_rapido';
  lanceInicial: number;
  lanceAtual: number;
  incrementoMinimo: number;
  precoArremateImediato?: number;
  precoUnitarioAtual: number;
  margemEstimadaRevenda: number;
  totalLances: number;
  ultimoLanceEmpresa?: string;
  terminaEm: string; // ISO date string
  status: AuctionStatus;
  raioKm: number;
  tipoFrete: 'FOB' | 'CIF';
  isDemo?: boolean;
}

export interface AuctionBid {
  id: string;
  loteId: string;
  compradorId: string;
  empresaNome: string;
  cnpjAnonimizado: string;
  valorLance: number;
  valorUnitario: number;
  criadoEm: string;
  ehVencedor: boolean;
  isDemo?: boolean;
}

export interface NegotiationProposal {
  id: string;
  loteId: string;
  tituloProduto: string;
  compradorId: string;
  compradorNome: string;
  fornecedorId: string;
  fornecedorNome: string;
  quantidadeCaixas: number;
  precoUnitarioOfertado: number;
  valorTotalProposta: number;
  status: 'pendente' | 'aceita' | 'recusada' | 'contraproposta';
  contrapropostaPrecoUnitario?: number;
  mensagem: string;
  criadaEm: string;
  isDemo?: boolean;
}

export interface CommissionRule {
  id: string;
  nomeModalidade: string;
  slug: string;
  percentualPadrao: number; // Ex: 6%, 20%, etc.
  descricao: string;
  taxaMinima?: number;
  ativo: boolean;
  atualizadoEm: string;
}

export interface EscrowOrder {
  id: string;
  codigoPedido: string;
  loteId: string;
  tituloLote: string;
  compradorId: string;
  compradorNome: string;
  fornecedorId: string;
  fornecedorNome: string;
  valorTotalArremate: number;
  percentualComissao: number;
  valorComissaoPlataforma: number;
  valorRepasseLiquidoFornecedor: number;
  statusPagamento:
    | 'aguardando_pagamento'
    | 'em_custodia_escrow'
    | 'repasse_liquidado_d0'
    | 'em_disputa'
    | 'estornado';
  statusLogistica: 'agendamento_doca' | 'em_transito_fob' | 'conferido_doca' | 'entregue';
  docaAgendada?: string;
  criadoEm: string;
  termoArremateHash?: string;
  comprovantePix?: string;
  motivoDisputa?: string;
  isDemo?: boolean;
}

export interface HomeBanner {
  id: string;
  titulo: string;
  subtitulo: string;
  eyebrow: string;
  ctaLabel: string;
  ctaHref: string;
  imagemUrl: string;
  ordem: number;
  ativo: boolean;
  intervaloSegundos: number;
  criadoEm: string;
  isDemo?: boolean;
}

export interface DemoCompanyShowcase {
  id: string;
  nomeFantasia: string;
  razaoSocial: string;
  cnpjMascarado: string;
  tipo: 'Comprador' | 'Fornecedor' | 'Indústria & Cerealista' | 'Pequeno Mercado';
  segmento: string;
  cidadeUf: string;
  destaque: string;
  categoriaSlug: string;
  imagemUrl: string;
  isDemo: true;
}

export interface DemoIndicatorSeries {
  label: string;
  valorFormatado: string;
  percentualBarra: number;
  cor: 'primary' | 'secondary' | 'tertiary' | 'amber';
  isDemo: true;
}

export type FiscalDocumentType = 'nfe' | 'danfe' | 'mdf' | 'damdf_cte' | 'cte';

export interface FiscalDocument {
  id: string;
  orderId: string;
  tipoDocumento: FiscalDocumentType;
  chaveAcesso: string;
  numeroNf?: number;
  serie?: string;
  cnpjEmitente?: string;
  cnpjDestinatario?: string;
  valorTotal?: number;
  status: string;
  xmlUrl?: string;
  danfeUrl?: string;
  protocoloAutorizacao?: string;
  motivoRejeicao?: string;
  criadoEm: string;
  isDemo?: boolean;
}

export interface SystemSetting {
  id: string;
  chave: string;
  valor: string;
  descricao: string;
  tipo: 'number' | 'boolean' | 'string';
  atualizadoEm: string;
}

export type GtinFormatType = 'EAN-8' | 'GTIN-12' | 'EAN-13' | 'GTIN-14';

export type BarcodeProviderId = 'oscbr' | 'si5_global' | 'kodebar';

export type GtinDataOrigin =
  | 'cache_memoria_24h'
  | 'cache_supabase'
  | 'oscbr'
  | 'si5_global'
  | 'kodebar'
  | 'manual'
  | 'modelo_demo';

export interface GtinCatalogProduct {
  id?: string;
  gtin: string;
  gtinTipo: GtinFormatType;
  nome: string;
  marca: string;
  descricao: string;
  categoria: string;
  imagemUrl?: string;
  peso: string;
  embalagem: string;
  ncm: string;
  cest: string;
  origemDados: GtinDataOrigin;
  edicaoManual: boolean;
  ultimaConsultaEm: string;
  atualizadoEm?: string;
}

export interface BarcodeLookupAttempt {
  provider: BarcodeProviderId | 'cache_memoria_24h' | 'cache_supabase' | 'modelo_demo';
  nomeExibicao: string;
  status:
    | 'encontrado'
    | 'cache_hit'
    | 'nao_encontrado'
    | 'erro_autenticacao'
    | 'token_nao_configurado'
    | 'franquia_esgotada'
    | 'circulacao_restrita'
    | 'desativado'
    | 'erro_provedor';
  httpStatus?: number;
  latenciaMs: number;
  mensagem: string;
}

export interface BarcodeProviderQuota {
  id?: string;
  provider: BarcodeProviderId;
  nomeExibicao: string;
  prioridade: number;
  ativo: boolean;
  tokenConfigurado: boolean;
  limiteDiario: number;
  limiteMensal: number;
  consumoDiario: number;
  consumoMensal: number;
  dataReferenciaDiaria: string;
  mesReferenciaMensal: string;
  ultimoStatusHttp?: number | null;
  ultimoErro?: string | null;
  ultimaChamadaEm?: string | null;
}

export interface BarcodeLookupLog {
  id: string;
  gtin: string;
  gtinTipo?: string;
  providerUtilizado: string;
  cacheHit: boolean;
  encontrado: boolean;
  statusHttp: number;
  tipoResultado:
    | 'cache_hit'
    | 'sucesso_api'
    | 'nao_encontrado'
    | 'erro_autenticacao'
    | 'franquia_esgotada'
    | 'erro_provedor'
    | 'codigo_invalido'
    | 'edicao_manual';
  mensagem: string;
  latenciaMs: number;
  criadoEm: string;
}

export interface ApiLogEntry {
  id: string;
  provider: string;
  gtin: string;
  timestamp: string;
  statusCode: number;
  latency: number;
  userId?: string | null;
}

export interface GtinDailyCreditPoint {
  date: string;
  label: string;
  oscbr: number;
  si5_global: number;
  kodebar: number;
  cacheHits: number;
  totalApis: number;
}

export interface GtinLocalCacheStatsSummary {
  activeEntries: number;
  hits: number;
  misses: number;
  hitRatePercent: number;
  ttlHours: number;
  backend: 'redis_e_memoria' | 'memoria_temporaria';
}

export type AdAnnouncementTarget = 'produto' | 'servico' | 'ambos';
export type AdAnnouncementType = 'produto' | 'servico';
export type AdAnnouncementStatus =
  | 'aguardando_pagamento'
  | 'pago_em_analise'
  | 'ativo'
  | 'pausado'
  | 'expirado'
  | 'rejeitado';

export interface AdPricingPlan {
  id: string;
  slug: string;
  nome: string;
  tipoAlvo: AdAnnouncementTarget;
  duracaoDias: number;
  preco: number;
  descricao: string;
  destaque: boolean;
  ordem: number;
  ativo: boolean;
  criadoEm?: string;
  atualizadoEm?: string;
}

export interface PaidAnnouncement {
  id: string;
  codigoAnuncio: string;
  userId?: string;
  planId: string;
  planNome?: string;
  anuncianteNome?: string;
  tipo: AdAnnouncementType;
  titulo: string;
  descricao: string;
  categoria: string;
  valorReferencia?: number | null;
  valorPlanoPago: number;
  duracaoDias: number;
  cidade: string;
  uf: string;
  contatoComercial: string;
  linkDestino?: string | null;
  imagemUrl?: string | null;
  status: AdAnnouncementStatus;
  pixTxid?: string | null;
  pixCopiaCola?: string | null;
  pagoEm?: string | null;
  expiraEm?: string | null;
  isDemo?: boolean;
  criadoEm: string;
  atualizadoEm?: string;
}
