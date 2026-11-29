-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261123000000_gtin_barcode_integration.sql
-- Descrição: Módulo de integração com APIs de código de barras (OSCBR, SI5 Global,
-- Kodebar), cache persistente sem duplicidade por GTIN (preservando zeros à esquerda),
-- controle de consumo de franquias, logs de auditoria e campos fiscais NCM/CEST/Peso.
-- ==============================================================================

-- 1. Enriquecer tabela products com campos fiscais e técnicos de catálogo GTIN
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS peso VARCHAR(60),
    ADD COLUMN IF NOT EXISTS ncm VARCHAR(12),
    ADD COLUMN IF NOT EXISTS cest VARCHAR(12),
    ADD COLUMN IF NOT EXISTS origem_dados_gtin VARCHAR(40);

-- 2. Tabela canônica e em cache de produtos consultados por GTIN (sem duplicidade)
CREATE TABLE IF NOT EXISTS public.gtin_catalog_cache (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    gtin VARCHAR(14) NOT NULL UNIQUE
        CHECK (gtin ~ '^([0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$'),
    gtin_tipo VARCHAR(20) NOT NULL
        CHECK (gtin_tipo IN ('EAN-8', 'GTIN-12', 'EAN-13', 'GTIN-14')),
    nome VARCHAR(255) NOT NULL,
    marca VARCHAR(140) NOT NULL DEFAULT '',
    descricao TEXT NOT NULL DEFAULT '',
    categoria VARCHAR(140) NOT NULL DEFAULT '',
    imagem_url TEXT,
    peso VARCHAR(60) NOT NULL DEFAULT '',
    embalagem VARCHAR(160) NOT NULL DEFAULT '',
    ncm VARCHAR(12) NOT NULL DEFAULT '',
    cest VARCHAR(12) NOT NULL DEFAULT '',
    origem_dados VARCHAR(40) NOT NULL
        CHECK (origem_dados IN ('oscbr', 'si5_global', 'kodebar', 'manual', 'cache_supabase')),
    edicao_manual BOOLEAN NOT NULL DEFAULT FALSE,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    criado_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    atualizado_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ultima_consulta_em TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_gtin_catalog_origem ON public.gtin_catalog_cache(origem_dados);
CREATE INDEX IF NOT EXISTS idx_gtin_catalog_ncm ON public.gtin_catalog_cache(ncm);
CREATE INDEX IF NOT EXISTS idx_gtin_catalog_updated ON public.gtin_catalog_cache(updated_at DESC);

-- 3. Tabela de controle de franquias e prioridade das APIs de código de barras
CREATE TABLE IF NOT EXISTS public.barcode_api_quotas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider VARCHAR(30) NOT NULL UNIQUE
        CHECK (provider IN ('oscbr', 'si5_global', 'kodebar')),
    nome_exibicao VARCHAR(80) NOT NULL,
    prioridade INT NOT NULL CHECK (prioridade BETWEEN 1 AND 10),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    limite_diario INT NOT NULL DEFAULT 100 CHECK (limite_diario >= 0),
    limite_mensal INT NOT NULL DEFAULT 3000 CHECK (limite_mensal >= 0),
    consumo_diario INT NOT NULL DEFAULT 0 CHECK (consumo_diario >= 0),
    consumo_mensal INT NOT NULL DEFAULT 0 CHECK (consumo_mensal >= 0),
    data_referencia_diaria DATE NOT NULL DEFAULT CURRENT_DATE,
    mes_referencia_mensal VARCHAR(7) NOT NULL DEFAULT TO_CHAR(TIMEZONE('utc', NOW()), 'YYYY-MM'),
    ultimo_status_http INT,
    ultimo_erro TEXT,
    ultima_chamada_em TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

INSERT INTO public.barcode_api_quotas (provider, nome_exibicao, prioridade, ativo, limite_diario, limite_mensal)
VALUES
    ('oscbr', 'OSCBR API GTIN', 1, TRUE, 300, 9000),
    ('si5_global', 'SI5 Global', 2, TRUE, 100, 3000),
    ('kodebar', 'Kodebar', 3, TRUE, 200, 5000)
ON CONFLICT (provider) DO NOTHING;

-- 4. Tabela de logs de auditoria e telemetria das consultas GTIN
CREATE TABLE IF NOT EXISTS public.barcode_api_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    gtin VARCHAR(14) NOT NULL,
    gtin_tipo VARCHAR(20),
    provider_utilizado VARCHAR(40) NOT NULL,
    cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
    encontrado BOOLEAN NOT NULL DEFAULT FALSE,
    status_http INT NOT NULL DEFAULT 200,
    tipo_resultado VARCHAR(40) NOT NULL
        CHECK (tipo_resultado IN (
            'cache_hit',
            'sucesso_api',
            'nao_encontrado',
            'erro_autenticacao',
            'franquia_esgotada',
            'erro_provedor',
            'codigo_invalido',
            'edicao_manual'
        )),
    mensagem TEXT,
    latencia_ms INT NOT NULL DEFAULT 0,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ip_origem VARCHAR(45),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_barcode_logs_gtin ON public.barcode_api_logs(gtin);
CREATE INDEX IF NOT EXISTS idx_barcode_logs_created ON public.barcode_api_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_barcode_logs_provider ON public.barcode_api_logs(provider_utilizado, tipo_resultado);

-- 5. Triggers de updated_at e auditoria WORM
DROP TRIGGER IF EXISTS trigger_gtin_catalog_updated_at ON public.gtin_catalog_cache;
CREATE TRIGGER trigger_gtin_catalog_updated_at
    BEFORE UPDATE ON public.gtin_catalog_cache
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_barcode_quotas_updated_at ON public.barcode_api_quotas;
CREATE TRIGGER trigger_barcode_quotas_updated_at
    BEFORE UPDATE ON public.barcode_api_quotas
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_audit_gtin_catalog ON public.gtin_catalog_cache;
CREATE TRIGGER trigger_audit_gtin_catalog
    AFTER INSERT OR UPDATE OR DELETE ON public.gtin_catalog_cache
    FOR EACH ROW EXECUTE FUNCTION public.audit_worm_trigger();

-- 6. Segurança RLS (Row Level Security)
ALTER TABLE public.gtin_catalog_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barcode_api_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barcode_api_logs ENABLE ROW LEVEL SECURITY;

-- Catálogo GTIN: usuários autenticados leem; fornecedores e admin master inserem/editam
DROP POLICY IF EXISTS "Autenticados leem catalogo GTIN" ON public.gtin_catalog_cache;
CREATE POLICY "Autenticados leem catalogo GTIN" ON public.gtin_catalog_cache
    FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Fornecedor ou admin cria item catalogo GTIN" ON public.gtin_catalog_cache;
CREATE POLICY "Fornecedor ou admin cria item catalogo GTIN" ON public.gtin_catalog_cache
    FOR INSERT WITH CHECK (
        public.is_sole_master_admin()
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid() AND p.role = 'fornecedor'
        )
    );

DROP POLICY IF EXISTS "Fornecedor ou admin edita item catalogo GTIN" ON public.gtin_catalog_cache;
CREATE POLICY "Fornecedor ou admin edita item catalogo GTIN" ON public.gtin_catalog_cache
    FOR UPDATE USING (
        public.is_sole_master_admin()
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid() AND p.role = 'fornecedor'
        )
    )
    WITH CHECK (
        public.is_sole_master_admin()
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid() AND p.role = 'fornecedor'
        )
    );

-- Franquias e logs de API: acesso exclusivo do Administrador Master único
DROP POLICY IF EXISTS "Admin gerencia franquias API GTIN" ON public.barcode_api_quotas;
CREATE POLICY "Admin gerencia franquias API GTIN" ON public.barcode_api_quotas
    FOR ALL USING (public.is_sole_master_admin())
    WITH CHECK (public.is_sole_master_admin());

DROP POLICY IF EXISTS "Admin visualiza logs API GTIN" ON public.barcode_api_logs;
CREATE POLICY "Admin visualiza logs API GTIN" ON public.barcode_api_logs
    FOR SELECT USING (public.is_sole_master_admin());
