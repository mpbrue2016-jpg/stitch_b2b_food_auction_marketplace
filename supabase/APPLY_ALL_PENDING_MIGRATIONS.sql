-- ============================================================================
-- VAREJISTA ONLINE - SQL CONSOLIDADO DAS MIGRATIONS PENDENTES (20261116..20261124)
-- Cole todo este arquivo no Supabase SQL Editor e clique em Run.
-- ============================================================================

-- >>> INICIO: 20261116000000_escrow_dispute_fields.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261116000000_escrow_dispute_fields.sql
-- Descrição: Paridade do schema SQL com ciclo completo de disputa e estorno Escrow
-- ==============================================================================

-- 1. Adiciona estado 'em_disputa' ao enum de status de pagamento Escrow
DO $$ BEGIN
    ALTER TYPE public.payment_status_type ADD VALUE IF NOT EXISTS 'em_disputa';
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. Campo motivo_disputa na tabela de pedidos Escrow
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS motivo_disputa TEXT;

-- 3. Índice parcial para triagem rápida de disputas abertas no painel Admin Master
CREATE INDEX IF NOT EXISTS idx_orders_em_disputa
    ON public.orders(created_at DESC)
    WHERE status_pagamento = 'em_disputa';

-- 4. Atualiza view executiva para excluir pedidos estornados dos totais financeiros
CREATE OR REPLACE VIEW public.v_dashboard_executivo AS
WITH metricas_leiloes AS (
    SELECT
        COUNT(*) AS total_leiloes,
        COUNT(*) FILTER (WHERE status = 'ativo') AS leiloes_ativos,
        COUNT(*) FILTER (WHERE status = 'homologado') AS leiloes_homologados,
        COUNT(*) FILTER (WHERE status = 'cancelado') AS leiloes_cancelados,
        COALESCE(SUM(lance_atual), 0) AS volume_total_arremate
    FROM public.auctions
),
metricas_usuarios AS (
    SELECT
        COUNT(*) AS total_usuarios,
        COUNT(*) FILTER (WHERE role = 'comprador') AS total_compradores,
        COUNT(*) FILTER (WHERE role = 'fornecedor') AS total_fornecedores,
        COUNT(*) FILTER (WHERE role = 'admin') AS total_admins,
        COUNT(*) FILTER (WHERE status_aprovacao = 'aprovado') AS usuarios_aprovados,
        COALESCE(SUM(limite_credito_escrow), 0) AS limite_credito_total
    FROM public.profiles
),
metricas_pagamentos AS (
    SELECT
        COUNT(*) AS total_pedidos,
        COALESCE(SUM(valor_total_arremate) FILTER (WHERE status_pagamento != 'estornado'), 0) AS valor_total_pedidos,
        COALESCE(SUM(valor_comissao_plataforma) FILTER (WHERE status_pagamento != 'estornado'), 0) AS comissao_total_plataforma,
        COALESCE(SUM(valor_repasse_liquido) FILTER (WHERE status_pagamento != 'estornado'), 0) AS repasse_total_liquido,
        COUNT(*) FILTER (WHERE status_pagamento = 'repasse_liquidado_d0') AS pagamentos_d0
    FROM public.orders
)
SELECT
    l.total_leiloes,
    l.leiloes_ativos,
    l.leiloes_homologados,
    l.volume_total_arremate,
    u.total_usuarios,
    u.total_compradores,
    u.total_fornecedores,
    u.total_admins,
    u.usuarios_aprovados,
    u.limite_credito_total,
    p.total_pedidos,
    p.valor_total_pedidos,
    p.comissao_total_plataforma,
    p.repasse_total_liquido,
    p.pagamentos_d0,
    TIMEZONE('utc', NOW()) AS data_atualizacao
FROM metricas_leiloes l
CROSS JOIN metricas_usuarios u
CROSS JOIN metricas_pagamentos p;

-- <<< FIM: 20261116000000_escrow_dispute_fields.sql

-- >>> INICIO: 20261117000000_complete_marketplace_tables_and_storage.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261117000000_complete_marketplace_tables_and_storage.sql
-- Descrição: Tabelas complementares (negociações, docas, banners, KYC, pagamentos),
-- trigger auth.users -> profiles, colunas extras, Storage buckets e RLS
-- ==============================================================================

-- 1. Colunas complementares em categories, products, auctions e orders
ALTER TABLE public.categories
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW());

ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS embalagem VARCHAR(160);

ALTER TABLE public.auctions
    ADD COLUMN IF NOT EXISTS raio_km INT NOT NULL DEFAULT 45;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS taxa_escrow_bancaria NUMERIC(15, 2) NOT NULL DEFAULT 3.85;

-- Preencher embalagem padrão onde nulo
UPDATE public.products
SET embalagem = 'Caixa c/ ' || GREATEST(unidades_por_embalagem, 1)::TEXT || ' un'
WHERE embalagem IS NULL;

-- 2. Trigger de sincronização automática auth.users -> public.profiles
-- IMPORTANTE: Nunca permite auto-cadastro como 'admin'. Apenas 'comprador' ou 'fornecedor'.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_meta JSONB := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
    v_requested_role TEXT := COALESCE(v_meta->>'role', 'comprador');
    v_safe_role public.user_role_type;
    v_cnpj VARCHAR(18);
    v_razao VARCHAR(255);
    v_fantasia VARCHAR(255);
BEGIN
    v_safe_role := CASE
        WHEN v_requested_role = 'fornecedor' THEN 'fornecedor'::public.user_role_type
        ELSE 'comprador'::public.user_role_type
    END;

    v_cnpj := NULLIF(TRIM(COALESCE(v_meta->>'cnpj', '')), '');
    IF v_cnpj IS NULL THEN
        v_cnpj := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 13));
    END IF;

    v_razao := COALESCE(NULLIF(TRIM(COALESCE(v_meta->>'razao_social', '')), ''), 'Empresa em Homologação B2B');
    v_fantasia := COALESCE(NULLIF(TRIM(COALESCE(v_meta->>'nome_fantasia', '')), ''), v_razao);

    INSERT INTO public.profiles (
        id,
        email,
        role,
        cnpj,
        razao_social,
        nome_fantasia,
        inscricao_estadual,
        cnae,
        telefone,
        cidade,
        uf,
        cep,
        logradouro,
        limite_credito_escrow,
        status_aprovacao
    ) VALUES (
        NEW.id,
        COALESCE(NEW.email, NEW.id::TEXT || '@placeholder.local'),
        v_safe_role,
        v_cnpj,
        v_razao,
        v_fantasia,
        NULLIF(v_meta->>'inscricao_estadual', ''),
        NULLIF(v_meta->>'cnae', ''),
        NULLIF(v_meta->>'telefone', ''),
        COALESCE(NULLIF(v_meta->>'cidade', ''), 'São Paulo'),
        COALESCE(NULLIF(UPPER(SUBSTRING(v_meta->>'uf', 1, 2)), ''), 'SP'),
        NULLIF(v_meta->>'cep', ''),
        NULLIF(v_meta->>'logradouro', ''),
        CASE WHEN v_safe_role = 'comprador' THEN 100000.00 ELSE 0.00 END,
        'em_analise'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 3. Tabela de Negociações B2B Diretas (Propostas e Contrapropostas)
CREATE TABLE IF NOT EXISTS public.negotiation_proposals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    auction_id UUID NOT NULL REFERENCES public.auctions(id) ON DELETE CASCADE,
    comprador_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    fornecedor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    quantidade_caixas INT NOT NULL CHECK (quantidade_caixas > 0),
    preco_unitario_ofertado NUMERIC(15, 2) NOT NULL CHECK (preco_unitario_ofertado > 0),
    valor_total_proposta NUMERIC(15, 2) NOT NULL CHECK (valor_total_proposta > 0),
    contraproposta_preco_unitario NUMERIC(15, 2),
    status VARCHAR(30) NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'aceita', 'recusada', 'contraproposta')),
    mensagem TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_proposals_auction ON public.negotiation_proposals(auction_id);
CREATE INDEX IF NOT EXISTS idx_proposals_comprador ON public.negotiation_proposals(comprador_id);
CREATE INDEX IF NOT EXISTS idx_proposals_fornecedor ON public.negotiation_proposals(fornecedor_id);

-- 4. Tabela de Agendamento de Docas (Logística FOB)
CREATE TABLE IF NOT EXISTS public.dock_appointments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    comprador_id UUID NOT NULL REFERENCES public.profiles(id),
    fornecedor_id UUID NOT NULL REFERENCES public.profiles(id),
    cd_origem VARCHAR(255) NOT NULL,
    doca_numero VARCHAR(60) NOT NULL,
    janela_horaria VARCHAR(60) NOT NULL,
    data_agendada DATE NOT NULL,
    placa_veiculo VARCHAR(12) NOT NULL,
    motorista_nome VARCHAR(120) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'agendado'
        CHECK (status IN ('agendado', 'em_doca', 'conferido_cega', 'liberado')),
    passe_entrada_hash VARCHAR(128) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW())
);

-- Previne conflito simultâneo na mesma doca/data/janela enquanto não liberada
CREATE UNIQUE INDEX IF NOT EXISTS uq_dock_slot_active
    ON public.dock_appointments(cd_origem, doca_numero, data_agendada, janela_horaria)
    WHERE status != 'liberado';

CREATE INDEX IF NOT EXISTS idx_dock_order ON public.dock_appointments(order_id);

-- 5. Tabela de Banners Rotativos da Home
CREATE TABLE IF NOT EXISTS public.home_banners (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    titulo VARCHAR(120) NOT NULL,
    subtitulo VARCHAR(220) NOT NULL DEFAULT '',
    eyebrow VARCHAR(90) NOT NULL DEFAULT 'Campanha Oficial Varejista Online',
    cta_label VARCHAR(40) NOT NULL DEFAULT 'Explorar Lotes',
    cta_href VARCHAR(255) NOT NULL DEFAULT '/catalogo',
    imagem_url TEXT NOT NULL,
    ordem INT NOT NULL DEFAULT 1,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    intervalo_segundos INT NOT NULL DEFAULT 6 CHECK (intervalo_segundos BETWEEN 3 AND 30),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW())
);

-- 6. Tabela de Documentos KYC & Compliance Sanitário
CREATE TABLE IF NOT EXISTS public.user_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    tipo_documento VARCHAR(60) NOT NULL
        CHECK (tipo_documento IN ('contrato_social', 'alvara_sanitario', 'cartao_cnpj', 'laudo_anvisa', 'outro')),
    nome_arquivo VARCHAR(255) NOT NULL,
    storage_path TEXT NOT NULL,
    mime_type VARCHAR(100),
    tamanho_bytes INT,
    status_validacao VARCHAR(30) NOT NULL DEFAULT 'em_analise'
        CHECK (status_validacao IN ('em_analise', 'aprovado', 'rejeitado')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_user_documents_user ON public.user_documents(user_id);

-- 7. Tabela de Transações de Pagamento PIX / Escrow
CREATE TABLE IF NOT EXISTS public.payment_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    txid VARCHAR(64) NOT NULL UNIQUE,
    metodo VARCHAR(30) NOT NULL DEFAULT 'pix_escrow',
    valor NUMERIC(15, 2) NOT NULL,
    pix_copia_cola TEXT NOT NULL,
    e2e_id VARCHAR(80),
    status VARCHAR(30) NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'pago', 'liquidado_d0', 'em_disputa', 'estornado')),
    paid_at TIMESTAMP WITH TIME ZONE,
    webhook_payload JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_order ON public.payment_transactions(order_id);

-- 8. Triggers de updated_at e Auditoria WORM nas novas tabelas
CREATE TRIGGER trigger_proposals_updated_at
    BEFORE UPDATE ON public.negotiation_proposals
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trigger_dock_updated_at
    BEFORE UPDATE ON public.dock_appointments
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trigger_banners_updated_at
    BEFORE UPDATE ON public.home_banners
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trigger_user_docs_updated_at
    BEFORE UPDATE ON public.user_documents
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trigger_payment_tx_updated_at
    BEFORE UPDATE ON public.payment_transactions
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trigger_audit_proposals
    AFTER INSERT OR UPDATE OR DELETE ON public.negotiation_proposals
    FOR EACH ROW EXECUTE FUNCTION public.audit_worm_trigger();

CREATE TRIGGER trigger_audit_dock
    AFTER INSERT OR UPDATE OR DELETE ON public.dock_appointments
    FOR EACH ROW EXECUTE FUNCTION public.audit_worm_trigger();

CREATE TRIGGER trigger_audit_commission_rules
    AFTER INSERT OR UPDATE OR DELETE ON public.commission_rules
    FOR EACH ROW EXECUTE FUNCTION public.audit_worm_trigger();

-- 9. RLS nas novas tabelas
ALTER TABLE public.negotiation_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dock_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.home_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

-- Propostas: comprador, fornecedor envolvido ou admin
DROP POLICY IF EXISTS "Partes veem suas negociações" ON public.negotiation_proposals;
CREATE POLICY "Partes veem suas negociações" ON public.negotiation_proposals
    FOR SELECT USING (
        auth.uid() = comprador_id
        OR auth.uid() = fornecedor_id
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

DROP POLICY IF EXISTS "Comprador ou admin cria proposta" ON public.negotiation_proposals;
CREATE POLICY "Comprador ou admin cria proposta" ON public.negotiation_proposals
    FOR INSERT WITH CHECK (
        auth.uid() = comprador_id
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

DROP POLICY IF EXISTS "Partes ou admin respondem proposta" ON public.negotiation_proposals;
CREATE POLICY "Partes ou admin respondem proposta" ON public.negotiation_proposals
    FOR UPDATE USING (
        auth.uid() = comprador_id
        OR auth.uid() = fornecedor_id
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

-- Docas: comprador, fornecedor envolvido ou admin
DROP POLICY IF EXISTS "Partes veem agendamentos de doca" ON public.dock_appointments;
CREATE POLICY "Partes veem agendamentos de doca" ON public.dock_appointments
    FOR SELECT USING (
        auth.uid() = comprador_id
        OR auth.uid() = fornecedor_id
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

DROP POLICY IF EXISTS "Comprador ou admin agenda doca" ON public.dock_appointments;
CREATE POLICY "Comprador ou admin agenda doca" ON public.dock_appointments
    FOR INSERT WITH CHECK (
        auth.uid() = comprador_id
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

DROP POLICY IF EXISTS "Fornecedor ou admin atualiza status doca" ON public.dock_appointments;
CREATE POLICY "Fornecedor ou admin atualiza status doca" ON public.dock_appointments
    FOR UPDATE USING (
        auth.uid() = fornecedor_id
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

-- Banners: leitura pública; gestão exclusiva admin
DROP POLICY IF EXISTS "Banners visíveis publicamente" ON public.home_banners;
CREATE POLICY "Banners visíveis publicamente" ON public.home_banners
    FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admin gerencia banners" ON public.home_banners;
CREATE POLICY "Admin gerencia banners" ON public.home_banners
    FOR ALL USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

-- Documentos KYC: dono ou admin
DROP POLICY IF EXISTS "Usuário vê próprios documentos KYC" ON public.user_documents;
CREATE POLICY "Usuário vê próprios documentos KYC" ON public.user_documents
    FOR SELECT USING (
        auth.uid() = user_id
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

DROP POLICY IF EXISTS "Usuário envia próprios documentos KYC" ON public.user_documents;
CREATE POLICY "Usuário envia próprios documentos KYC" ON public.user_documents
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admin valida documentos KYC" ON public.user_documents;
CREATE POLICY "Admin valida documentos KYC" ON public.user_documents
    FOR UPDATE USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

-- Transações PIX: comprador, fornecedor do pedido ou admin
DROP POLICY IF EXISTS "Partes veem transações PIX do pedido" ON public.payment_transactions;
CREATE POLICY "Partes veem transações PIX do pedido" ON public.payment_transactions
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = payment_transactions.order_id
            AND (o.comprador_id = auth.uid() OR o.fornecedor_id = auth.uid())
        )
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
    );

-- 10. Garantir categorias completas (incluindo Cerealista & Grãos) e Regras de Comissão
INSERT INTO public.categories (id, nome, slug, icone, descricao) VALUES
('c1000000-0000-0000-0000-000000000011', 'Cerealista & Grãos', 'cerealista', 'grain', 'Sacaria de arroz, feijão, milho, soja, aveia e grãos beneficiados')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.commission_rules (id, nome_modalidade, slug, percentual_padrao, taxa_minima, descricao, ativo) VALUES
('b1000000-0000-0000-0000-000000000001', 'Leilões Industriais Padrão (Pregão)', 'leilao', 6.00, 150.00, 'Comissão padrão aplicada sobre pregões eletrônicos de grande volume.', TRUE),
('b1000000-0000-0000-0000-000000000002', 'Giro Rápido & Validade Próxima (FEFO)', 'giro_rapido', 8.50, 100.00, 'Taxa para liquidação acelerada de lotes com validade inferior a 60 dias.', TRUE),
('b1000000-0000-0000-0000-000000000003', 'Venda Direta & Cargas Fechadas (FOB)', 'venda_direta', 5.00, 200.00, 'Negociação direta de pallets fechados direto da fábrica.', TRUE),
('b1000000-0000-0000-0000-000000000004', 'Intermediação & Arbitragem Especial B2B', 'operacao_especial', 20.00, 500.00, 'Operações com garantia integral de recompra ou lotes de alto valor agregado.', TRUE)
ON CONFLICT (slug) DO NOTHING;

-- 11. Seed inicial dos 4 Banners Oficiais
INSERT INTO public.home_banners (id, eyebrow, titulo, subtitulo, cta_label, cta_href, imagem_url, ordem, ativo, intervalo_segundos)
SELECT 'd1000000-0000-0000-0000-000000000001', 'Pequenos Mercados & Minimercados · Estoque Parado', 'Tem Estoque Parado no Seu Mercado? Transforme em Dinheiro Hoje', 'Liquide fardos encalhados, sobras de compra ou itens perto do vencimento para mais de 3.140 compradores com custódia Escrow D+0.', 'Liquidar Meu Estoque Parado', '/produtos/novo?modelo=pequeno_mercado', '/images/banners/banner-pequenos-mercados.jpg', 1, TRUE, 6
WHERE NOT EXISTS (SELECT 1 FROM public.home_banners WHERE id = 'd1000000-0000-0000-0000-000000000001');

INSERT INTO public.home_banners (id, eyebrow, titulo, subtitulo, cta_label, cta_href, imagem_url, ordem, ativo, intervalo_segundos)
SELECT 'd1000000-0000-0000-0000-000000000002', 'Rodada Industrial SP · Custódia Escrow BACEN', 'Cargas Fechadas direto da Indústria com até 70% OFF', 'Negocie paletes PBR homologados ANVISA/MAPA com repasse D+0 garantido e retirada FOB agendada em 48 horas.', 'Explorar Leilões ao Vivo', '/leiloes', '/images/banners/banner-atacado-pallets.jpg', 2, TRUE, 6
WHERE NOT EXISTS (SELECT 1 FROM public.home_banners WHERE id = 'd1000000-0000-0000-0000-000000000002');

INSERT INTO public.home_banners (id, eyebrow, titulo, subtitulo, cta_label, cta_href, imagem_url, ordem, ativo, intervalo_segundos)
SELECT 'd1000000-0000-0000-0000-000000000003', 'Pregões Multi-Setor · Cerealista, Hortifruti & Limpeza', 'Cerealista, Hortifruti CEASA e Higiene e Limpeza em Lotes', 'Arroz, feijão em sacaria, caixas frescas de hortifruti e combos de limpeza com deságio imediato para mercados e atacarejos.', 'Filtrar Pregões por Segmento', '/leiloes', '/images/banners/banner-safra-alimentos.jpg', 3, TRUE, 6
WHERE NOT EXISTS (SELECT 1 FROM public.home_banners WHERE id = 'd1000000-0000-0000-0000-000000000003');

INSERT INTO public.home_banners (id, eyebrow, titulo, subtitulo, cta_label, cta_href, imagem_url, ordem, ativo, intervalo_segundos)
SELECT 'd1000000-0000-0000-0000-000000000004', 'Liquidez Imediata · Escoamento B2B', 'Transforme Estoque Parado em Liquidez em até 48 Horas', 'Publique pontas de lote com NF-e integrada, agendamento de doca no CD e pagamento protegido via PIX SPI.', 'Anunciar Lote Agora', '/produtos/novo', '/images/banners/banner-logistica-docas.jpg', 4, TRUE, 6
WHERE NOT EXISTS (SELECT 1 FROM public.home_banners WHERE id = 'd1000000-0000-0000-0000-000000000004');

-- 12. Storage Buckets (kyc-docs privado, lot-images público leitura, banners público leitura)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('kyc-docs', 'kyc-docs', FALSE, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
    ('lot-images', 'lot-images', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
    ('banners', 'banners', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Políticas de Storage
DO $$ BEGIN
    CREATE POLICY "Leitura pública de imagens de lotes" ON storage.objects
        FOR SELECT USING (bucket_id IN ('lot-images', 'banners'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "Fornecedor e admin enviam imagens de lotes" ON storage.objects
        FOR INSERT WITH CHECK (
            bucket_id = 'lot-images'
            AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('fornecedor', 'admin'))
        );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "Admin envia imagens de banners" ON storage.objects
        FOR INSERT WITH CHECK (
            bucket_id = 'banners'
            AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
        );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "Usuário envia e lê próprios docs KYC" ON storage.objects
        FOR ALL USING (
            bucket_id = 'kyc-docs'
            AND (
                (storage.foldername(name))[1] = auth.uid()::TEXT
                OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
            )
        )
        WITH CHECK (
            bucket_id = 'kyc-docs'
            AND (
                (storage.foldername(name))[1] = auth.uid()::TEXT
                OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')
            )
        );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 13. Habilitar Realtime nas tabelas de lances, leilões, negociações e pedidos
DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.auctions;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bids;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.negotiation_proposals;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- <<< FIM: 20261117000000_complete_marketplace_tables_and_storage.sql

-- >>> INICIO: 20261119000000_admin_cpf_support.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261119000000_admin_cpf_support.sql
-- Descrição: Suporte a Administrador Master autenticado por CPF (sem CNPJ)
-- e senha exclusiva no backend (/api/auth/admin-login)
-- ==============================================================================

-- 1. Adicionar coluna CPF na tabela de perfis e permitir CNPJ nulo apenas para role = 'admin'
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS cpf VARCHAR(14) UNIQUE;

ALTER TABLE public.profiles
    ALTER COLUMN cnpj DROP NOT NULL;

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_doc_required_chk;

ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_doc_required_chk
    CHECK (
        role = 'admin'
        OR (cnpj IS NOT NULL AND LENGTH(TRIM(cnpj)) > 0)
    );

CREATE INDEX IF NOT EXISTS idx_profiles_cpf
    ON public.profiles (cpf)
    WHERE cpf IS NOT NULL;

-- 2. Atualizar trigger de auditoria WORM para usar CPF/ID como protocolo quando CNPJ for nulo (Admin)
CREATE OR REPLACE FUNCTION public.audit_worm_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_payload JSONB;
    v_protocolo VARCHAR(100);
    v_hash_input TEXT;
    v_tipo_evento VARCHAR(100);
BEGIN
    CASE TG_TABLE_NAME
        WHEN 'auctions' THEN
            v_tipo_evento := 'leilao_' || LOWER(TG_OP);
            v_protocolo := 'LOTE-' || COALESCE(NEW.codigo_lote, OLD.codigo_lote);
        WHEN 'bids' THEN
            v_tipo_evento := 'lance_' || LOWER(TG_OP);
            v_protocolo := 'LANCE-' || COALESCE(NEW.id::TEXT, OLD.id::TEXT);
        WHEN 'orders' THEN
            v_tipo_evento := 'pedido_' || LOWER(TG_OP);
            v_protocolo := 'ORDEM-' || COALESCE(NEW.codigo_pedido, OLD.codigo_pedido);
        WHEN 'profiles' THEN
            v_tipo_evento := 'perfil_' || LOWER(TG_OP);
            v_protocolo := 'PERFIL-' || COALESCE(NEW.cnpj, NEW.cpf, OLD.cnpj, OLD.cpf, NEW.id::TEXT, OLD.id::TEXT);
        WHEN 'webhooks_logs' THEN
            v_tipo_evento := 'webhook_' || LOWER(TG_OP);
            v_protocolo := 'WEBHOOK-' || COALESCE(NEW.endpoint, OLD.endpoint);
        ELSE
            v_tipo_evento := LOWER(TG_TABLE_NAME) || '_' || LOWER(TG_OP);
            v_protocolo := 'SYS-' || COALESCE(NEW.id::TEXT, OLD.id::TEXT);
    END CASE;

    v_payload := jsonb_build_object(
        'table', TG_TABLE_NAME,
        'operation', LOWER(TG_OP),
        'old_data', CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE NULL END,
        'new_data', CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END,
        'timestamp', TIMEZONE('utc', NOW()),
        'user_id', auth.uid(),
        'protocolo', v_protocolo
    );

    v_hash_input := v_protocolo || '|' || LOWER(TG_OP) || '|' ||
                    CAST(TIMEZONE('utc', NOW()) AS TEXT) || '|' ||
                    COALESCE(v_payload::TEXT, '{}');

    INSERT INTO public.audit_worm_logs (
        id,
        tipo_evento,
        protocolo,
        payload_json,
        merkle_root_hash,
        responsavel_id,
        created_at
    ) VALUES (
        gen_random_uuid(),
        v_tipo_evento,
        v_protocolo,
        v_payload,
        encode(digest(v_hash_input, 'sha256'), 'hex'),
        auth.uid(),
        TIMEZONE('utc', NOW())
    );

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$;

-- ==============================================================================
-- EXEMPLO PARA PROMOVER SEU USUÁRIO ADMIN NO SUPABASE SQL EDITOR (SEM CNPJ, COM CPF):
-- 1. Crie o usuário Admin em Authentication -> Users (Add user) com e-mail e sua senha exclusiva.
-- 2. Execute o SQL abaixo substituindo o e-mail e o CPF reais do administrador:
--
-- INSERT INTO public.profiles (
--     id, email, role, cnpj, cpf, razao_social, nome_fantasia, status_aprovacao, limite_credito_escrow
-- )
-- SELECT
--     u.id,
--     u.email,
--     'admin'::public.user_role_type,
--     NULL,
--     '000.000.000-00',
--     'Administração Master Varejista Online',
--     'Admin Master',
--     'aprovado',
--     0
-- FROM auth.users u
-- WHERE u.email = 'seu-email-admin@dominio.com.br'
-- ON CONFLICT (id) DO UPDATE SET
--     role = 'admin'::public.user_role_type,
--     cnpj = NULL,
--     cpf = EXCLUDED.cpf,
--     status_aprovacao = 'aprovado';
-- ==============================================================================

-- <<< FIM: 20261119000000_admin_cpf_support.sql

-- >>> INICIO: 20261120000000_demo_vs_real_separation.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261120000000_demo_vs_real_separation.sql
-- Descrição: Separação estrutural e de segurança entre AMBIENTE MODELO (is_demo = TRUE)
-- e AMBIENTE ORIGINAL (is_demo = FALSE), suporte a Pessoa Física (CPF) e Jurídica (CNPJ),
-- políticas RLS endurecidas e triggers bloqueando mutação/conversão de dados modelo.
-- ==============================================================================

-- 1. Colunas de separação de ambiente e perfil cadastral em public.profiles
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS tipo_pessoa VARCHAR(2) NOT NULL DEFAULT 'PJ',
    ADD COLUMN IF NOT EXISTS perfil_comercial VARCHAR(40) NOT NULL DEFAULT 'comprador';

DO $$ BEGIN
    ALTER TABLE public.profiles
        DROP CONSTRAINT IF EXISTS profiles_tipo_pessoa_chk;
    ALTER TABLE public.profiles
        ADD CONSTRAINT profiles_tipo_pessoa_chk CHECK (tipo_pessoa IN ('PF', 'PJ'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_doc_required_chk;

ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_doc_required_chk
    CHECK (
        role = 'admin'
        OR (tipo_pessoa = 'PF' AND cpf IS NOT NULL AND LENGTH(TRIM(cpf)) > 0)
        OR (tipo_pessoa = 'PJ' AND cnpj IS NOT NULL AND LENGTH(TRIM(cnpj)) > 0)
    );

-- 2. Coluna is_demo nas demais tabelas transacionais e de catálogo
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.auctions
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.bids
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.negotiation_proposals
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.dock_appointments
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.home_banners
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.notifications
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

-- 3. Backfill seguro dos registros demonstrativos pré-semeados (20261114000004 & 20261117000000)
UPDATE public.profiles
SET is_demo = TRUE,
    perfil_comercial = CASE WHEN role = 'admin' THEN 'admin' ELSE role::TEXT END
WHERE id IN (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '33333333-3333-3333-3333-333333333333'
);

UPDATE public.products
SET is_demo = TRUE
WHERE id::TEXT LIKE 'p1000000-%'
   OR fornecedor_id = '33333333-3333-3333-3333-333333333333';

UPDATE public.auctions
SET is_demo = TRUE
WHERE id::TEXT LIKE 'a1000000-%'
   OR EXISTS (
       SELECT 1 FROM public.products p
       WHERE p.id = auctions.produto_id AND p.is_demo = TRUE
   );

UPDATE public.bids
SET is_demo = TRUE
WHERE id::TEXT LIKE 'b1000000-%'
   OR EXISTS (
       SELECT 1 FROM public.auctions a
       WHERE a.id = bids.auction_id AND a.is_demo = TRUE
   );

UPDATE public.orders
SET is_demo = TRUE
WHERE id::TEXT LIKE 'o1000000-%'
   OR codigo_pedido = 'PED-2026-0001';

UPDATE public.notifications
SET is_demo = TRUE
WHERE id::TEXT LIKE 'n1000000-%';

UPDATE public.home_banners
SET is_demo = TRUE
WHERE id::TEXT LIKE 'd1000000-%';

-- 4. Índices para filtragem rápida por ambiente (Modelo vs Original)
CREATE INDEX IF NOT EXISTS idx_profiles_is_demo ON public.profiles(is_demo);
CREATE INDEX IF NOT EXISTS idx_products_is_demo ON public.products(is_demo);
CREATE INDEX IF NOT EXISTS idx_auctions_is_demo ON public.auctions(is_demo, status);
CREATE INDEX IF NOT EXISTS idx_bids_is_demo ON public.bids(is_demo, auction_id);
CREATE INDEX IF NOT EXISTS idx_orders_is_demo ON public.orders(is_demo, comprador_id, fornecedor_id);
CREATE INDEX IF NOT EXISTS idx_proposals_is_demo ON public.negotiation_proposals(is_demo);
CREATE INDEX IF NOT EXISTS idx_banners_is_demo ON public.home_banners(is_demo, ativo, ordem);

-- 5. Atualizar trigger handle_new_user(): usuários reais SEMPRE nascem com is_demo = FALSE
-- Suporta Pessoa Física (CPF) e Pessoa Jurídica (CNPJ), bloqueando auto-promoção para admin
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_meta JSONB := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
    v_requested_role TEXT := COALESCE(v_meta->>'role', 'comprador');
    v_safe_role public.user_role_type;
    v_tipo_pessoa VARCHAR(2);
    v_perfil_comercial VARCHAR(40);
    v_cnpj VARCHAR(18);
    v_cpf VARCHAR(14);
    v_razao VARCHAR(255);
    v_fantasia VARCHAR(255);
BEGIN
    v_safe_role := CASE
        WHEN v_requested_role = 'fornecedor' THEN 'fornecedor'::public.user_role_type
        ELSE 'comprador'::public.user_role_type
    END;

    v_tipo_pessoa := CASE
        WHEN UPPER(COALESCE(v_meta->>'tipo_pessoa', 'PJ')) = 'PF' THEN 'PF'
        ELSE 'PJ'
    END;

    v_perfil_comercial := COALESCE(
        NULLIF(TRIM(COALESCE(v_meta->>'perfil_comercial', '')), ''),
        v_safe_role::TEXT
    );
    IF v_perfil_comercial = 'admin' THEN
        v_perfil_comercial := v_safe_role::TEXT;
    END IF;

    v_cpf := NULLIF(TRIM(COALESCE(v_meta->>'cpf', '')), '');
    v_cnpj := NULLIF(TRIM(COALESCE(v_meta->>'cnpj', '')), '');

    IF v_tipo_pessoa = 'PF' THEN
        IF v_cpf IS NULL THEN
            v_cpf := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 9));
        END IF;
        -- Pessoa física não exige CNPJ
    ELSE
        IF v_cnpj IS NULL THEN
            v_cnpj := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 13));
        END IF;
    END IF;

    v_razao := COALESCE(
        NULLIF(TRIM(COALESCE(v_meta->>'razao_social', '')), ''),
        CASE WHEN v_tipo_pessoa = 'PF' THEN 'Operador Pessoa Física' ELSE 'Empresa em Homologação B2B' END
    );
    v_fantasia := COALESCE(NULLIF(TRIM(COALESCE(v_meta->>'nome_fantasia', '')), ''), v_razao);

    INSERT INTO public.profiles (
        id,
        email,
        role,
        tipo_pessoa,
        perfil_comercial,
        is_demo,
        cnpj,
        cpf,
        razao_social,
        nome_fantasia,
        inscricao_estadual,
        cnae,
        telefone,
        cidade,
        uf,
        cep,
        logradouro,
        limite_credito_escrow,
        status_aprovacao
    ) VALUES (
        NEW.id,
        COALESCE(NEW.email, NEW.id::TEXT || '@placeholder.local'),
        v_safe_role,
        v_tipo_pessoa,
        v_perfil_comercial,
        FALSE,
        v_cnpj,
        v_cpf,
        v_razao,
        v_fantasia,
        NULLIF(v_meta->>'inscricao_estadual', ''),
        NULLIF(v_meta->>'cnae', ''),
        NULLIF(v_meta->>'telefone', ''),
        COALESCE(NULLIF(v_meta->>'cidade', ''), 'São Paulo'),
        COALESCE(NULLIF(UPPER(SUBSTRING(v_meta->>'uf', 1, 2)), ''), 'SP'),
        NULLIF(v_meta->>'cep', ''),
        NULLIF(v_meta->>'logradouro', ''),
        CASE WHEN v_safe_role = 'comprador' THEN 100000.00 ELSE 0.00 END,
        'em_analise'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

-- 6. Função de blindagem no banco de dados contra alteração/conversão de dados modelo
CREATE OR REPLACE FUNCTION public.enforce_demo_separation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_jwt_role TEXT := COALESCE(auth.role(), '');
    v_is_admin BOOLEAN := FALSE;
    v_target_demo BOOLEAN := FALSE;
BEGIN
    IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        v_is_admin := TRUE;
    ELSIF v_uid IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = v_uid AND p.role = 'admin' AND p.is_demo = FALSE
        ) INTO v_is_admin;
    END IF;

    IF v_is_admin THEN
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.is_demo = TRUE THEN
            RAISE EXCEPTION 'Operação negada: apenas administradores autorizados podem criar registros demonstrativos (is_demo).';
        END IF;

        IF TG_TABLE_NAME = 'bids' THEN
            SELECT COALESCE(a.is_demo, FALSE) INTO v_target_demo
            FROM public.auctions a WHERE a.id = NEW.auction_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido enviar lances reais em lotes demonstrativos.';
            END IF;
        ELSIF TG_TABLE_NAME = 'negotiation_proposals' THEN
            SELECT COALESCE(a.is_demo, FALSE) INTO v_target_demo
            FROM public.auctions a WHERE a.id = NEW.auction_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido enviar propostas reais em lotes demonstrativos.';
            END IF;
        ELSIF TG_TABLE_NAME = 'orders' AND NEW.auction_id IS NOT NULL THEN
            SELECT COALESCE(a.is_demo, FALSE) INTO v_target_demo
            FROM public.auctions a WHERE a.id = NEW.auction_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido fechar pedidos reais em lotes demonstrativos.';
            END IF;
        ELSIF TG_TABLE_NAME = 'auctions' THEN
            SELECT COALESCE(pr.is_demo, FALSE) INTO v_target_demo
            FROM public.products pr WHERE pr.id = NEW.produto_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido vincular leilões reais a produtos demonstrativos.';
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.is_demo = TRUE OR NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN
            RAISE EXCEPTION 'Operação negada: registros demonstrativos são imutáveis para usuários comuns e não podem ser convertidos em dados reais.';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.is_demo = TRUE THEN
            RAISE EXCEPTION 'Operação negada: registros demonstrativos não podem ser removidos por usuários comuns.';
        END IF;
        RETURN OLD;
    END IF;

    RETURN NULL;
END;
$$;

-- Trigger específico de proteção em profiles (usuário comum não muda is_demo/role/status_aprovacao/limite)
CREATE OR REPLACE FUNCTION public.protect_profile_governance_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_jwt_role TEXT := COALESCE(auth.role(), '');
    v_is_admin BOOLEAN := FALSE;
BEGIN
    IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE
        ) INTO v_is_admin;
    END IF;

    IF NOT v_is_admin THEN
        IF OLD.is_demo = TRUE OR NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN
            RAISE EXCEPTION 'Perfis modelo não podem ser modificados nem convertidos.';
        END IF;
        IF NEW.role IS DISTINCT FROM OLD.role
           OR NEW.status_aprovacao IS DISTINCT FROM OLD.status_aprovacao
           OR NEW.limite_credito_escrow IS DISTINCT FROM OLD.limite_credito_escrow THEN
            RAISE EXCEPTION 'Alteração de perfil/aprovação/limite requer autorização administrativa.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_protect_profile_governance ON public.profiles;
CREATE TRIGGER trigger_protect_profile_governance
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.protect_profile_governance_fields();

DROP TRIGGER IF EXISTS trigger_demo_sep_products ON public.products;
CREATE TRIGGER trigger_demo_sep_products
    BEFORE INSERT OR UPDATE OR DELETE ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.enforce_demo_separation();

DROP TRIGGER IF EXISTS trigger_demo_sep_auctions ON public.auctions;
CREATE TRIGGER trigger_demo_sep_auctions
    BEFORE INSERT OR UPDATE OR DELETE ON public.auctions
    FOR EACH ROW EXECUTE FUNCTION public.enforce_demo_separation();

DROP TRIGGER IF EXISTS trigger_demo_sep_bids ON public.bids;
CREATE TRIGGER trigger_demo_sep_bids
    BEFORE INSERT OR UPDATE OR DELETE ON public.bids
    FOR EACH ROW EXECUTE FUNCTION public.enforce_demo_separation();

DROP TRIGGER IF EXISTS trigger_demo_sep_orders ON public.orders;
CREATE TRIGGER trigger_demo_sep_orders
    BEFORE INSERT OR UPDATE OR DELETE ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.enforce_demo_separation();

DROP TRIGGER IF EXISTS trigger_demo_sep_proposals ON public.negotiation_proposals;
CREATE TRIGGER trigger_demo_sep_proposals
    BEFORE INSERT OR UPDATE OR DELETE ON public.negotiation_proposals
    FOR EACH ROW EXECUTE FUNCTION public.enforce_demo_separation();

DROP TRIGGER IF EXISTS trigger_demo_sep_docks ON public.dock_appointments;
CREATE TRIGGER trigger_demo_sep_docks
    BEFORE INSERT OR UPDATE OR DELETE ON public.dock_appointments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_demo_separation();

DROP TRIGGER IF EXISTS trigger_demo_sep_banners ON public.home_banners;
CREATE TRIGGER trigger_demo_sep_banners
    BEFORE INSERT OR UPDATE OR DELETE ON public.home_banners
    FOR EACH ROW EXECUTE FUNCTION public.enforce_demo_separation();

-- 7. Reforço de RLS para impedir mutações em registros is_demo por não-admins
DROP POLICY IF EXISTS "Fornecedor ou admin gerencia seus produtos" ON public.products;
CREATE POLICY "Fornecedor ou admin gerencia seus produtos" ON public.products
    FOR ALL USING (
        (fornecedor_id = auth.uid() AND is_demo = FALSE)
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    )
    WITH CHECK (
        (fornecedor_id = auth.uid() AND is_demo = FALSE)
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    );

DROP POLICY IF EXISTS "Fornecedor ou admin cria e atualiza leilões" ON public.auctions;
CREATE POLICY "Fornecedor ou admin cria e atualiza leilões" ON public.auctions
    FOR ALL USING (
        (
            is_demo = FALSE
            AND EXISTS (
                SELECT 1 FROM public.products prod
                WHERE prod.id = auctions.produto_id AND prod.fornecedor_id = auth.uid() AND prod.is_demo = FALSE
            )
        )
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    )
    WITH CHECK (
        (
            is_demo = FALSE
            AND EXISTS (
                SELECT 1 FROM public.products prod
                WHERE prod.id = auctions.produto_id AND prod.fornecedor_id = auth.uid() AND prod.is_demo = FALSE
            )
        )
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    );

DROP POLICY IF EXISTS "Compradores autenticados podem enviar lances" ON public.bids;
CREATE POLICY "Compradores autenticados podem enviar lances" ON public.bids
    FOR INSERT WITH CHECK (
        auth.uid() = comprador_id
        AND is_demo = FALSE
        AND EXISTS (
            SELECT 1 FROM public.auctions a
            WHERE a.id = bids.auction_id AND a.is_demo = FALSE
        )
    );

DROP POLICY IF EXISTS "Compradores autenticados ou admin criam pedidos" ON public.orders;
CREATE POLICY "Compradores autenticados ou admin criam pedidos" ON public.orders
    FOR INSERT WITH CHECK (
        (auth.uid() = comprador_id AND is_demo = FALSE)
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    );

DROP POLICY IF EXISTS "Partes envolvidas ou admin atualizam pedidos" ON public.orders;
CREATE POLICY "Partes envolvidas ou admin atualizam pedidos" ON public.orders
    FOR UPDATE USING (
        ((auth.uid() = comprador_id OR auth.uid() = fornecedor_id) AND is_demo = FALSE)
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    )
    WITH CHECK (
        ((auth.uid() = comprador_id OR auth.uid() = fornecedor_id) AND is_demo = FALSE)
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    );

DROP POLICY IF EXISTS "Comprador ou admin cria proposta" ON public.negotiation_proposals;
CREATE POLICY "Comprador ou admin cria proposta" ON public.negotiation_proposals
    FOR INSERT WITH CHECK (
        (
            auth.uid() = comprador_id
            AND is_demo = FALSE
            AND EXISTS (
                SELECT 1 FROM public.auctions a
                WHERE a.id = negotiation_proposals.auction_id AND a.is_demo = FALSE
            )
        )
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    );

DROP POLICY IF EXISTS "Partes ou admin respondem proposta" ON public.negotiation_proposals;
CREATE POLICY "Partes ou admin respondem proposta" ON public.negotiation_proposals
    FOR UPDATE USING (
        ((auth.uid() = comprador_id OR auth.uid() = fornecedor_id) AND is_demo = FALSE)
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    )
    WITH CHECK (
        ((auth.uid() = comprador_id OR auth.uid() = fornecedor_id) AND is_demo = FALSE)
        OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_demo = FALSE)
    );

-- <<< FIM: 20261120000000_demo_vs_real_separation.sql

-- >>> INICIO: 20261121000000_sole_admin_restriction.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261121000000_sole_admin_restriction.sql
-- Descrição: Restrição fixa e exclusiva do perfil Administrador Master
-- exclusivamente para o e-mail 'mpbrue2016@gmail.com' e CPF '11567025854' (sem CNPJ).
-- ==============================================================================

-- 1. Despromover qualquer registro anterior com role = 'admin' que não corresponda ao titular fixo
UPDATE public.profiles
SET role = 'comprador'::public.user_role_type,
    perfil_comercial = CASE WHEN is_demo = TRUE THEN 'comprador' ELSE COALESCE(NULLIF(perfil_comercial, 'admin'), 'comprador') END
WHERE role = 'admin'::public.user_role_type
  AND (
    LOWER(TRIM(COALESCE(email, ''))) <> 'mpbrue2016@gmail.com'
    OR REGEXP_REPLACE(COALESCE(cpf, ''), '\D', '', 'g') <> '11567025854'
  );

-- Garantir que nenhum outro e-mail retenha o CPF reservado do Administrador Master único
UPDATE public.profiles
SET cpf = NULL
WHERE REGEXP_REPLACE(COALESCE(cpf, ''), '\D', '', 'g') = '11567025854'
  AND LOWER(TRIM(COALESCE(email, ''))) <> 'mpbrue2016@gmail.com';

-- 2. Se o titular autorizado já existir em auth.users / profiles, vincula e promove com segurança (sem CNPJ, com CPF fixo)
UPDATE public.profiles
SET role = 'admin'::public.user_role_type,
    cpf = '115.670.258-54',
    cnpj = NULL,
    tipo_pessoa = 'PF',
    perfil_comercial = 'admin',
    is_demo = FALSE,
    status_aprovacao = 'aprovado'
WHERE LOWER(TRIM(email)) = 'mpbrue2016@gmail.com';

INSERT INTO public.profiles (
    id,
    email,
    role,
    tipo_pessoa,
    perfil_comercial,
    is_demo,
    cnpj,
    cpf,
    razao_social,
    nome_fantasia,
    status_aprovacao,
    limite_credito_escrow
)
SELECT
    u.id,
    'mpbrue2016@gmail.com',
    'admin'::public.user_role_type,
    'PF',
    'admin',
    FALSE,
    NULL,
    '115.670.258-54',
    'Administração Master Varejista Online',
    'Admin Master',
    'aprovado',
    0
FROM auth.users u
WHERE LOWER(TRIM(u.email)) = 'mpbrue2016@gmail.com'
ON CONFLICT (id) DO UPDATE SET
    role = 'admin'::public.user_role_type,
    cnpj = NULL,
    cpf = '115.670.258-54',
    tipo_pessoa = 'PF',
    perfil_comercial = 'admin',
    is_demo = FALSE,
    status_aprovacao = 'aprovado';

-- 3. Restrição CHECK fixa na tabela public.profiles
ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_sole_admin_chk;

ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_sole_admin_chk
    CHECK (
        role <> 'admin'::public.user_role_type
        OR (
            LOWER(TRIM(email)) = 'mpbrue2016@gmail.com'
            AND REGEXP_REPLACE(COALESCE(cpf, ''), '\D', '', 'g') = '11567025854'
            AND cnpj IS NULL
            AND is_demo = FALSE
        )
    );

-- 4. Trigger de blindagem no PostgreSQL impedindo qualquer criação/promoção de outro admin ou uso indevido do CPF reservado
CREATE OR REPLACE FUNCTION public.enforce_sole_admin_policy()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT := LOWER(TRIM(COALESCE(NEW.email, '')));
    v_cpf_digits TEXT := REGEXP_REPLACE(COALESCE(NEW.cpf, ''), '\D', '', 'g');
BEGIN
    IF NEW.role = 'admin'::public.user_role_type THEN
        IF v_email <> 'mpbrue2016@gmail.com' OR v_cpf_digits <> '11567025854' THEN
            RAISE EXCEPTION 'Acesso negado: apenas mpbrue2016@gmail.com com CPF 11567025854 pode assumir o perfil administrativo.';
        END IF;
        NEW.cnpj := NULL;
        NEW.cpf := '115.670.258-54';
        NEW.is_demo := FALSE;
        NEW.tipo_pessoa := 'PF';
        NEW.perfil_comercial := 'admin';
    ELSIF v_cpf_digits = '11567025854' AND v_email <> 'mpbrue2016@gmail.com' THEN
        RAISE EXCEPTION 'Operação negada: CPF reservado exclusivamente ao Administrador Master autorizado.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_enforce_sole_admin_policy ON public.profiles;
CREATE TRIGGER trigger_enforce_sole_admin_policy
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.enforce_sole_admin_policy();

-- 5. Reforçar funções auxiliares de governança e RLS para exigirem explicitamente o titular único
CREATE OR REPLACE FUNCTION public.protect_profile_governance_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_jwt_role TEXT := COALESCE(auth.role(), '');
    v_auth_email TEXT := '';
    v_is_admin BOOLEAN := FALSE;
BEGIN
    IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role = 'admin'
              AND p.is_demo = FALSE
              AND LOWER(TRIM(p.email)) = 'mpbrue2016@gmail.com'
              AND REGEXP_REPLACE(COALESCE(p.cpf, ''), '\D', '', 'g') = '11567025854'
        ) INTO v_is_admin;

        IF NOT v_is_admin AND NEW.id = auth.uid() THEN
            SELECT LOWER(TRIM(COALESCE(u.email, '')))
            INTO v_auth_email
            FROM auth.users u
            WHERE u.id = auth.uid();

            IF v_auth_email = 'mpbrue2016@gmail.com'
               AND REGEXP_REPLACE(COALESCE(NEW.cpf, ''), '\D', '', 'g') = '11567025854' THEN
                v_is_admin := TRUE;
            END IF;
        END IF;
    END IF;

    IF NOT v_is_admin THEN
        IF OLD.is_demo = TRUE OR NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN
            RAISE EXCEPTION 'Perfis modelo não podem ser modificados nem convertidos.';
        END IF;
        IF NEW.role IS DISTINCT FROM OLD.role
           OR NEW.status_aprovacao IS DISTINCT FROM OLD.status_aprovacao
           OR NEW.limite_credito_escrow IS DISTINCT FROM OLD.limite_credito_escrow THEN
            RAISE EXCEPTION 'Alteração de perfil/aprovação/limite requer autorização administrativa.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_demo_separation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_jwt_role TEXT := COALESCE(auth.role(), '');
    v_is_admin BOOLEAN := FALSE;
    v_target_demo BOOLEAN := FALSE;
BEGIN
    IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        v_is_admin := TRUE;
    ELSIF v_uid IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = v_uid
              AND p.role = 'admin'
              AND p.is_demo = FALSE
              AND LOWER(TRIM(p.email)) = 'mpbrue2016@gmail.com'
              AND REGEXP_REPLACE(COALESCE(p.cpf, ''), '\D', '', 'g') = '11567025854'
        ) INTO v_is_admin;
    END IF;

    IF v_is_admin THEN
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.is_demo = TRUE THEN
            RAISE EXCEPTION 'Operação negada: apenas o administrador autorizado pode criar registros demonstrativos (is_demo).';
        END IF;

        IF TG_TABLE_NAME = 'bids' THEN
            SELECT COALESCE(a.is_demo, FALSE) INTO v_target_demo FROM public.auctions a WHERE a.id = NEW.auction_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido enviar lances reais em lotes demonstrativos.';
            END IF;
        ELSIF TG_TABLE_NAME = 'negotiation_proposals' THEN
            SELECT COALESCE(a.is_demo, FALSE) INTO v_target_demo FROM public.auctions a WHERE a.id = NEW.auction_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido enviar propostas reais em lotes demonstrativos.';
            END IF;
        ELSIF TG_TABLE_NAME = 'orders' AND NEW.auction_id IS NOT NULL THEN
            SELECT COALESCE(a.is_demo, FALSE) INTO v_target_demo FROM public.auctions a WHERE a.id = NEW.auction_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido fechar pedidos reais em lotes demonstrativos.';
            END IF;
        ELSIF TG_TABLE_NAME = 'auctions' THEN
            SELECT COALESCE(pr.is_demo, FALSE) INTO v_target_demo FROM public.products pr WHERE pr.id = NEW.produto_id;
            IF v_target_demo THEN
                RAISE EXCEPTION 'Operação negada: não é permitido vincular leilões reais a produtos demonstrativos.';
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.is_demo = TRUE OR NEW.is_demo IS DISTINCT FROM OLD.is_demo THEN
            RAISE EXCEPTION 'Operação negada: registros demonstrativos são imutáveis para usuários comuns e não podem ser convertidos em dados reais.';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.is_demo = TRUE THEN
            RAISE EXCEPTION 'Operação negada: registros demonstrativos não podem ser removidos por usuários comuns.';
        END IF;
        RETURN OLD;
    END IF;

    RETURN NULL;
END;
$$;

-- 6. Helper SECURITY DEFINER sem recursão para políticas RLS de public.profiles
CREATE OR REPLACE FUNCTION public.is_sole_master_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role = 'admin'::public.user_role_type
          AND p.is_demo = FALSE
          AND LOWER(TRIM(COALESCE(p.email, ''))) = 'mpbrue2016@gmail.com'
          AND REGEXP_REPLACE(COALESCE(p.cpf, ''), '\D', '', 'g') = '11567025854'
    );
$$;

-- Substitui políticas auto-referenciais em profiles e libera INSERT do próprio auth.uid()
-- (o trigger enforce_sole_admin_policy e o CHECK impedem qualquer escalonamento para admin)
DROP POLICY IF EXISTS "Usuário visualiza próprio perfil" ON public.profiles;
CREATE POLICY "Usuário visualiza próprio perfil" ON public.profiles
    FOR SELECT USING (auth.uid() = id OR public.is_sole_master_admin());

DROP POLICY IF EXISTS "Usuário insere próprio perfil" ON public.profiles;
CREATE POLICY "Usuário insere próprio perfil" ON public.profiles
    FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Usuário atualiza próprio perfil" ON public.profiles;
CREATE POLICY "Usuário atualiza próprio perfil" ON public.profiles
    FOR UPDATE USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Admin gerencia perfis" ON public.profiles;
CREATE POLICY "Admin gerencia perfis" ON public.profiles
    FOR ALL USING (public.is_sole_master_admin())
    WITH CHECK (public.is_sole_master_admin());

-- <<< FIM: 20261121000000_sole_admin_restriction.sql

-- >>> INICIO: 20261122000000_fiscal_settings_subcategories_rls.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261122000000_fiscal_settings_subcategories_rls.sql
-- Descrição: RLS administrativo e fiscal para system_settings, subcategories e
-- fiscal_documents + carga inicial idempotente de categorias, subcategorias,
-- regras de comissão e parâmetros globais da plataforma.
-- ==============================================================================

-- 1. Garantir coluna is_demo em fiscal_documents para isolamento Modelo vs Original
ALTER TABLE public.fiscal_documents
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_fiscal_documents_is_demo
    ON public.fiscal_documents(is_demo, order_id);

-- 2. Políticas RLS para system_settings (leitura pública já existente; escrita exclusiva do Admin Master)
DROP POLICY IF EXISTS "Admin gerencia configuracoes do sistema" ON public.system_settings;
CREATE POLICY "Admin gerencia configuracoes do sistema" ON public.system_settings
    FOR ALL USING (public.is_sole_master_admin())
    WITH CHECK (public.is_sole_master_admin());

-- 3. Políticas RLS para subcategories e categories
DROP POLICY IF EXISTS "Admin gerencia subcategorias" ON public.subcategories;
CREATE POLICY "Admin gerencia subcategorias" ON public.subcategories
    FOR ALL USING (public.is_sole_master_admin())
    WITH CHECK (public.is_sole_master_admin());

DROP POLICY IF EXISTS "Admin gerencia categorias" ON public.categories;
CREATE POLICY "Admin gerencia categorias" ON public.categories
    FOR ALL USING (public.is_sole_master_admin())
    WITH CHECK (public.is_sole_master_admin());

DROP POLICY IF EXISTS "Admin gerencia regras de comissão" ON public.commission_rules;
CREATE POLICY "Admin gerencia regras de comissão" ON public.commission_rules
    FOR ALL USING (public.is_sole_master_admin())
    WITH CHECK (public.is_sole_master_admin());

-- 4. Políticas RLS completas para fiscal_documents (NF-e / DANFE / MDF-e)
DROP POLICY IF EXISTS "Partes veem documentos fiscais próprios" ON public.fiscal_documents;
CREATE POLICY "Partes veem documentos fiscais próprios" ON public.fiscal_documents
    FOR SELECT USING (
        public.is_sole_master_admin()
        OR EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = fiscal_documents.order_id
              AND (o.comprador_id = auth.uid() OR o.fornecedor_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS "Fornecedor ou admin emite documentos fiscais" ON public.fiscal_documents;
CREATE POLICY "Fornecedor ou admin emite documentos fiscais" ON public.fiscal_documents
    FOR ALL USING (
        public.is_sole_master_admin()
        OR EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = fiscal_documents.order_id
              AND o.fornecedor_id = auth.uid()
              AND COALESCE(o.is_demo, FALSE) = FALSE
        )
    )
    WITH CHECK (
        public.is_sole_master_admin()
        OR (
            COALESCE(fiscal_documents.is_demo, FALSE) = FALSE
            AND EXISTS (
                SELECT 1 FROM public.orders o
                WHERE o.id = fiscal_documents.order_id
                  AND o.fornecedor_id = auth.uid()
                  AND COALESCE(o.is_demo, FALSE) = FALSE
            )
        )
    );

-- 5. Carga inicial idempotente das 8 categorias oficiais B2B
INSERT INTO public.categories (nome, slug, icone, descricao, ativo)
VALUES
    ('Alimentos Secos & Mercearia', 'alimentos-secos', 'inventory_2', 'Grãos empacotados, cafés, massas, farinhas e alimentos não perecíveis.', TRUE),
    ('Laticínios & Frios', 'laticinios-frios', 'egg_alt', 'Leite UHT, queijos, manteigas e derivados de cadeia fria.', TRUE),
    ('Bebidas & Sucos', 'bebidas-sucos', 'local_drink', 'Refrigerantes, sucos integrais, isotônicos e águas em fardos.', TRUE),
    ('Óleos, Azeites & Gorduras', 'mercearia-basica', 'kitchen', 'Óleos de soja, azeites extravirgens, açúcar e itens de alto giro.', TRUE),
    ('Doces, Biscoitos & Bomboniere', 'mercearia-doce', 'cookie', 'Chocolates, biscoitos, snacks e linhas sazonais de varejo.', TRUE),
    ('Higiene & Limpeza', 'higiene-limpeza', 'cleaning_services', 'Detergentes, sabões, desinfetantes e descartáveis industriais.', TRUE),
    ('Cerealista & Grãos', 'cerealista', 'grain', 'Sacaria 25kg/30kg e fardos de arroz, feijão, milho e trigo.', TRUE),
    ('Hortifruti & Frescos', 'hortifruti', 'eco', 'Caixas CEAGESP/CEASA de frutas, legumes e verduras em ciclo FEFO.', TRUE)
ON CONFLICT (slug) DO UPDATE SET
    nome = EXCLUDED.nome,
    icone = EXCLUDED.icone,
    ativo = TRUE;

-- 6. Carga inicial idempotente de subcategorias vinculadas às categorias
INSERT INTO public.subcategories (category_id, nome, slug, icone, descricao, ativo)
SELECT c.id, v.nome, v.slug, v.icone, v.descricao, TRUE
FROM public.categories c
JOIN (
    VALUES
        ('alimentos-secos', 'Cafés & Achocolatados', 'cafes-achocolatados', 'coffee', 'Torrados, moídos, solúveis e cápsulas em caixa master'),
        ('alimentos-secos', 'Massas & Farináceos', 'massas-farinaceos', 'bakery_dining', 'Macarrão, farinha de trigo e misturas industriais'),
        ('laticinios-frios', 'Leite UHT & Longa Vida', 'leite-uht', 'egg_alt', 'Caixas fechadas de 12L e paletes integrais/desnatados'),
        ('laticinios-frios', 'Queijos & Embutidos Refrigerados', 'queijos-embutidos', 'kitchen', 'Peças fechadas para fatiamento e autosserviço'),
        ('bebidas-sucos', 'Refrigerantes & Águas', 'refrigerantes-aguas', 'local_drink', 'PET 2L, latas e packs promocionais'),
        ('bebidas-sucos', 'Sucos & Néctares', 'sucos-nectares', 'local_bar', 'Caixas Tetra Pak e sucos integrais'),
        ('mercearia-basica', 'Óleos & Azeites', 'oleos-azeites', 'oil_barrel', 'Óleo de soja, milho, girassol e azeite extravirgem'),
        ('mercearia-basica', 'Açúcares & Temperos', 'acucares-temperos', 'restaurant', 'Cristal, refinado e condimentos em fardos'),
        ('mercearia-doce', 'Biscoitos & Bolachas', 'biscoitos-bolachas', 'cookie', 'Cream cracker, recheados e wafers'),
        ('mercearia-doce', 'Chocolates & Bomboniere', 'chocolates-bomboniere', 'cake', 'Barras, caixas sortidas e itens sazonais'),
        ('higiene-limpeza', 'Limpeza Doméstica & Industrial', 'limpeza-pesada', 'cleaning_services', 'Detergentes, amaciantes e água sanitária'),
        ('higiene-limpeza', 'Papelaria & Descartáveis', 'papelaria-descartaveis', 'layers', 'Papel higiênico, toalha interfolhada e embalagens'),
        ('cerealista', 'Arroz & Feijão em Sacaria', 'arroz-feijao-sacaria', 'grain', 'Sacos 25kg/30kg e fardos 30kg para empacotamento/varejo'),
        ('cerealista', 'Grãos & Milho Beneficiado', 'graos-beneficiados', 'agriculture', 'Milho, soja e lentilha em lotes fechados'),
        ('hortifruti', 'Frutas & Cítricos CEASA', 'frutas-ceasa', 'eco', 'Caixas padronizadas com giro rápido FEFO'),
        ('hortifruti', 'Legumes & Raízes Lavadas', 'legumes-raizes', 'spa', 'Batata, cebola, tomate e folhosos paletizados')
) AS v(parent_slug, nome, slug, icone, descricao)
  ON c.slug = v.parent_slug
ON CONFLICT (category_id, slug) DO UPDATE SET
    nome = EXCLUDED.nome,
    icone = EXCLUDED.icone,
    ativo = TRUE;

-- 7. Carga inicial idempotente de regras de comissão (Take-Rate)
INSERT INTO public.commission_rules (nome_modalidade, slug, percentual_padrao, descricao, taxa_minima, ativo)
VALUES
    ('Leilões Industriais Padrão (Pregão)', 'leilao', 6.00, 'Take-rate padrão aplicado sobre pregões B2B de lotes fechados.', 150.00, TRUE),
    ('Giro Rápido & Validade Próxima (FEFO)', 'giro_rapido', 8.50, 'Taxa para liquidação acelerada de lotes com validade inferior a 60 dias.', 100.00, TRUE),
    ('Venda Direta & Cargas Fechadas (FOB)', 'venda_direta', 5.00, 'Negociação direta de paletes fechados sem disputa de lances.', 200.00, TRUE),
    ('Operação Especial & Arbitragem Garantida', 'operacao_especial', 20.00, 'Operações especiais com garantia integral de custódia e mediação.', 500.00, TRUE)
ON CONFLICT (slug) DO NOTHING;

-- 8. Parâmetros Globais do Sistema (system_settings)
INSERT INTO public.system_settings (chave, valor, descricao, tipo)
VALUES
    ('anti_sniping_janela_minutos', '3', 'Prorrogação automática em minutos quando há lance na reta final.', 'number'),
    ('escrow_prazo_liberacao_horas', '48', 'Prazo máximo (h) para conferência FOB após check-in na doca antes da mediação.', 'number'),
    ('taxa_escrow_bancaria_fixa', '15.00', 'Tarifa bancária fixa de custódia PIX SPI / STR por ordem (R$).', 'number'),
    ('validade_minima_lote_dias', '15', 'Shelf-life mínimo em dias permitido para publicação de lotes.', 'number'),
    ('exigir_kyc_aprovado_para_lance', 'true', 'Exige cadastro aprovado pelo compliance antes de lances de alto valor.', 'boolean'),
    ('retirada_fob_janela_padrao_horas', '48', 'Janela operacional padrão para retirada FOB após pagamento em Escrow.', 'number'),
    ('plataforma_status_operacional', 'ativo', 'Estado global do pregão eletrônico e liquidação SPI D+0.', 'string')
ON CONFLICT (chave) DO NOTHING;

-- <<< FIM: 20261122000000_fiscal_settings_subcategories_rls.sql

-- >>> INICIO: 20261123000000_gtin_barcode_integration.sql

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

-- <<< FIM: 20261123000000_gtin_barcode_integration.sql

-- >>> INICIO: 20261124000000_api_logs_table.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261124000000_api_logs_table.sql
-- Descrição: Criação da tabela `api_logs` para rastrear todas as chamadas de
-- consulta de código de barras (provider, gtin, timestamp, status_code,
-- latency e user_id) com preservação de zeros à esquerda e políticas RLS.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.api_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    provider VARCHAR(40) NOT NULL,
    gtin VARCHAR(14) NOT NULL,
    timestamp TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    status_code INT NOT NULL,
    latency INT NOT NULL DEFAULT 0 CHECK (latency >= 0),
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_api_logs_timestamp ON public.api_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_api_logs_gtin ON public.api_logs(gtin);
CREATE INDEX IF NOT EXISTS idx_api_logs_provider_status ON public.api_logs(provider, status_code);
CREATE INDEX IF NOT EXISTS idx_api_logs_user_id ON public.api_logs(user_id);

ALTER TABLE public.api_logs ENABLE ROW LEVEL SECURITY;

-- Leitura restrita exclusivamente ao Administrador Master único
DROP POLICY IF EXISTS "Admin visualiza api_logs" ON public.api_logs;
CREATE POLICY "Admin visualiza api_logs" ON public.api_logs
    FOR SELECT USING (public.is_sole_master_admin());

-- Inserção permitida para requisições autenticadas associadas ao próprio usuário (ou admin)
-- Chamadas server-side via service_role continuam operando normalmente
DROP POLICY IF EXISTS "Backend autenticado registra api_logs" ON public.api_logs;
CREATE POLICY "Backend autenticado registra api_logs" ON public.api_logs
    FOR INSERT WITH CHECK (
        public.is_sole_master_admin()
        OR (
            auth.uid() IS NOT NULL
            AND (user_id IS NULL OR user_id = auth.uid())
        )
    );

-- <<< FIM: 20261124000000_api_logs_table.sql


-- >>> INICIO: 20261128000000_fix_handle_new_user_and_audit_trigger.sql

-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261128000000_fix_handle_new_user_and_audit_trigger.sql
-- Descrição: Corrige search_path = public, extensions na trigger audit_worm_trigger()
-- e na função handle_new_user() para impedir erro "function digest(text, unknown)
-- does not exist" ou falhas de constraint durante o cadastro.
-- ==============================================================================

DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
EXCEPTION
    WHEN OTHERS THEN
        BEGIN
            CREATE EXTENSION IF NOT EXISTS "pgcrypto";
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
END $$;

CREATE OR REPLACE FUNCTION public.audit_worm_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_payload JSONB;
    v_protocolo VARCHAR(100);
    v_hash_input TEXT;
    v_tipo_evento VARCHAR(100);
    v_hash_hex VARCHAR(128);
BEGIN
    CASE TG_TABLE_NAME
        WHEN 'auctions' THEN
            v_tipo_evento := 'leilao_' || LOWER(TG_OP);
            v_protocolo := 'LOTE-' || COALESCE(NEW.codigo_lote, OLD.codigo_lote);
        WHEN 'bids' THEN
            v_tipo_evento := 'lance_' || LOWER(TG_OP);
            v_protocolo := 'LANCE-' || COALESCE(NEW.id::TEXT, OLD.id::TEXT);
        WHEN 'orders' THEN
            v_tipo_evento := 'pedido_' || LOWER(TG_OP);
            v_protocolo := 'ORDEM-' || COALESCE(NEW.codigo_pedido, OLD.codigo_pedido);
        WHEN 'profiles' THEN
            v_tipo_evento := 'perfil_' || LOWER(TG_OP);
            v_protocolo := 'PERFIL-' || COALESCE(NEW.cnpj, NEW.cpf, OLD.cnpj, OLD.cpf, NEW.id::TEXT, OLD.id::TEXT);
        WHEN 'webhooks_logs' THEN
            v_tipo_evento := 'webhook_' || LOWER(TG_OP);
            v_protocolo := 'WEBHOOK-' || COALESCE(NEW.endpoint, OLD.endpoint);
        ELSE
            v_tipo_evento := LOWER(TG_TABLE_NAME) || '_' || LOWER(TG_OP);
            v_protocolo := 'SYS-' || COALESCE(NEW.id::TEXT, OLD.id::TEXT);
    END CASE;

    v_payload := jsonb_build_object(
        'table', TG_TABLE_NAME,
        'operation', LOWER(TG_OP),
        'old_data', CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE NULL END,
        'new_data', CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END,
        'timestamp', TIMEZONE('utc', NOW()),
        'user_id', auth.uid(),
        'protocolo', v_protocolo
    );

    v_hash_input := v_protocolo || '|' || LOWER(TG_OP) || '|' ||
                    CAST(TIMEZONE('utc', NOW()) AS TEXT) || '|' ||
                    COALESCE(v_payload::TEXT, '{}');

    BEGIN
        v_hash_hex := encode(digest(v_hash_input, 'sha256'), 'hex');
    EXCEPTION
        WHEN undefined_function THEN
            v_hash_hex := REPEAT(md5(v_hash_input), 2);
    END;

    BEGIN
        INSERT INTO public.audit_worm_logs (
            id,
            tipo_evento,
            protocolo,
            payload_json,
            merkle_root_hash,
            responsavel_id,
            created_at
        ) VALUES (
            gen_random_uuid(),
            v_tipo_evento,
            v_protocolo,
            v_payload,
            v_hash_hex,
            auth.uid(),
            TIMEZONE('utc', NOW())
        );
    EXCEPTION
        WHEN OTHERS THEN
            RAISE WARNING 'audit_worm_trigger aviso não bloqueante (%): %', TG_TABLE_NAME, SQLERRM;
    END;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_meta JSONB := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
    v_requested_role TEXT := COALESCE(v_meta->>'role', 'comprador');
    v_safe_role public.user_role_type;
    v_tipo_pessoa VARCHAR(10);
    v_perfil_comercial VARCHAR(40);
    v_cpf VARCHAR(14);
    v_cnpj VARCHAR(18);
    v_razao VARCHAR(255);
    v_fantasia VARCHAR(255);
    v_email TEXT := LOWER(TRIM(COALESCE(NEW.email, NEW.id::TEXT || '@placeholder.local')));
BEGIN
    v_safe_role := CASE
        WHEN v_requested_role = 'fornecedor' THEN 'fornecedor'::public.user_role_type
        ELSE 'comprador'::public.user_role_type
    END;

    v_tipo_pessoa := CASE
        WHEN UPPER(COALESCE(v_meta->>'tipo_pessoa', 'PJ')) = 'PF' THEN 'PF'
        ELSE 'PJ'
    END;

    v_perfil_comercial := CASE
        WHEN COALESCE(v_meta->>'perfil_comercial', '') IN ('comprador', 'fornecedor', 'anunciante', 'empresa', 'pessoa_fisica')
            THEN v_meta->>'perfil_comercial'
        WHEN v_tipo_pessoa = 'PF' THEN 'pessoa_fisica'
        WHEN v_safe_role = 'fornecedor' THEN 'fornecedor'
        ELSE 'comprador'
    END;

    v_cpf := NULLIF(TRIM(COALESCE(v_meta->>'cpf', '')), '');
    v_cnpj := NULLIF(TRIM(COALESCE(v_meta->>'cnpj', '')), '');

    IF v_tipo_pessoa = 'PF' THEN
        IF v_cpf IS NULL THEN
            v_cpf := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 9));
        END IF;
        v_cnpj := NULL;
    ELSE
        IF v_cnpj IS NULL THEN
            v_cnpj := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 13));
        END IF;
    END IF;

    v_razao := COALESCE(
        NULLIF(TRIM(COALESCE(v_meta->>'razao_social', '')), ''),
        CASE WHEN v_tipo_pessoa = 'PF' THEN 'Operador Pessoa Física' ELSE 'Empresa em Homologação B2B' END
    );
    v_fantasia := COALESCE(NULLIF(TRIM(COALESCE(v_meta->>'nome_fantasia', '')), ''), v_razao);

    INSERT INTO public.profiles (
        id,
        email,
        role,
        tipo_pessoa,
        perfil_comercial,
        is_demo,
        cnpj,
        cpf,
        razao_social,
        nome_fantasia,
        inscricao_estadual,
        cnae,
        telefone,
        cidade,
        uf,
        cep,
        logradouro,
        limite_credito_escrow,
        status_aprovacao
    ) VALUES (
        NEW.id,
        v_email,
        v_safe_role,
        v_tipo_pessoa,
        v_perfil_comercial,
        FALSE,
        v_cnpj,
        v_cpf,
        v_razao,
        v_fantasia,
        NULLIF(v_meta->>'inscricao_estadual', ''),
        NULLIF(v_meta->>'cnae', ''),
        NULLIF(v_meta->>'telefone', ''),
        COALESCE(NULLIF(v_meta->>'cidade', ''), 'São Paulo'),
        COALESCE(NULLIF(UPPER(SUBSTRING(v_meta->>'uf', 1, 2)), ''), 'SP'),
        NULLIF(v_meta->>'cep', ''),
        NULLIF(v_meta->>'logradouro', ''),
        0.00,
        'em_analise'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- <<< FIM: 20261128000000_fix_handle_new_user_and_audit_trigger.sql


-- >>> INICIO: 20261129000000_separate_profile_uniqueness.sql

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_cnpj_key,
    DROP CONSTRAINT IF EXISTS profiles_cpf_key;

DROP INDEX IF EXISTS public.profiles_cnpj_key;
DROP INDEX IF EXISTS public.profiles_cpf_key;
DROP INDEX IF EXISTS public.idx_profiles_cpf_unique;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_cnpj_perfil_unique
    ON public.profiles (cnpj, perfil_comercial)
    WHERE cnpj IS NOT NULL AND COALESCE(is_demo, FALSE) = FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_cpf_perfil_unique
    ON public.profiles (cpf, perfil_comercial)
    WHERE cpf IS NOT NULL AND COALESCE(is_demo, FALSE) = FALSE;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_meta JSONB := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
    v_requested_role TEXT := LOWER(TRIM(COALESCE(v_meta->>'role', 'comprador')));
    v_raw_perfil TEXT := LOWER(TRIM(COALESCE(v_meta->>'perfil_comercial', '')));
    v_tipo_pessoa VARCHAR(10);
    v_perfil_comercial VARCHAR(40);
    v_safe_role public.user_role_type;
    v_cpf VARCHAR(14);
    v_cnpj VARCHAR(18);
    v_razao VARCHAR(255);
    v_fantasia VARCHAR(255);
    v_email TEXT := LOWER(TRIM(COALESCE(NEW.email, NEW.id::TEXT || '@placeholder.local')));
BEGIN
    v_tipo_pessoa := CASE
        WHEN UPPER(COALESCE(v_meta->>'tipo_pessoa', 'PJ')) = 'PF' THEN 'PF'
        ELSE 'PJ'
    END;

    v_perfil_comercial := CASE
        WHEN v_raw_perfil IN ('comprador', 'fornecedor', 'anunciante', 'empresa', 'pessoa_fisica')
            THEN v_raw_perfil
        WHEN v_tipo_pessoa = 'PF' THEN 'pessoa_fisica'
        WHEN v_requested_role = 'fornecedor' THEN 'fornecedor'
        ELSE 'comprador'
    END;

    v_safe_role := CASE
        WHEN v_requested_role = 'fornecedor' OR v_perfil_comercial IN ('fornecedor', 'anunciante')
            THEN 'fornecedor'::public.user_role_type
        ELSE 'comprador'::public.user_role_type
    END;

    v_cpf := NULLIF(TRIM(COALESCE(v_meta->>'cpf', '')), '');
    v_cnpj := NULLIF(TRIM(COALESCE(v_meta->>'cnpj', '')), '');

    IF v_tipo_pessoa = 'PF' THEN
        IF v_cpf IS NULL THEN
            v_cpf := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 9));
        END IF;
        v_cnpj := NULL;
    ELSE
        IF v_cnpj IS NULL THEN
            v_cnpj := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 13));
        END IF;
    END IF;

    v_razao := COALESCE(
        NULLIF(TRIM(COALESCE(v_meta->>'razao_social', '')), ''),
        CASE WHEN v_tipo_pessoa = 'PF' THEN 'Operador Pessoa Física' ELSE 'Empresa em Homologação B2B' END
    );
    v_fantasia := COALESCE(NULLIF(TRIM(COALESCE(v_meta->>'nome_fantasia', '')), ''), v_razao);

    INSERT INTO public.profiles (
        id,
        email,
        role,
        tipo_pessoa,
        perfil_comercial,
        is_demo,
        cnpj,
        cpf,
        razao_social,
        nome_fantasia,
        inscricao_estadual,
        cnae,
        telefone,
        cidade,
        uf,
        cep,
        logradouro,
        limite_credito_escrow,
        status_aprovacao
    ) VALUES (
        NEW.id,
        v_email,
        v_safe_role,
        v_tipo_pessoa,
        v_perfil_comercial,
        FALSE,
        v_cnpj,
        v_cpf,
        v_razao,
        v_fantasia,
        NULLIF(v_meta->>'inscricao_estadual', ''),
        NULLIF(v_meta->>'cnae', ''),
        NULLIF(v_meta->>'telefone', ''),
        COALESCE(NULLIF(v_meta->>'cidade', ''), 'São Paulo'),
        COALESCE(NULLIF(UPPER(SUBSTRING(v_meta->>'uf', 1, 2)), ''), 'SP'),
        NULLIF(v_meta->>'cep', ''),
        NULLIF(v_meta->>'logradouro', ''),
        0.00,
        'em_analise'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.check_cadastro_availability(
    p_email TEXT,
    p_cpf TEXT,
    p_cnpj TEXT,
    p_perfil_comercial TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_cpf TEXT := NULLIF(TRIM(COALESCE(p_cpf, '')), '');
    v_cnpj TEXT := NULLIF(TRIM(COALESCE(p_cnpj, '')), '');
    v_cpf_digits TEXT := REGEXP_REPLACE(COALESCE(p_cpf, ''), '\D', '', 'g');
    v_cnpj_digits TEXT := REGEXP_REPLACE(COALESCE(p_cnpj, ''), '\D', '', 'g');
    v_perfil TEXT := LOWER(TRIM(COALESCE(p_perfil_comercial, 'comprador')));
    v_email_taken BOOLEAN := FALSE;
    v_cnpj_taken BOOLEAN := FALSE;
    v_cpf_taken BOOLEAN := FALSE;
    v_admin_cpf BOOLEAN := (v_cpf_digits = '11567025854' AND v_email <> 'mpbrue2016@gmail.com');
BEGIN
    IF v_email <> '' THEN
        SELECT EXISTS (
            SELECT 1 FROM auth.users u WHERE LOWER(TRIM(COALESCE(u.email, ''))) = v_email
            UNION ALL
            SELECT 1 FROM public.profiles p WHERE LOWER(TRIM(COALESCE(p.email, ''))) = v_email
        ) INTO v_email_taken;
    END IF;

    IF v_cnpj IS NOT NULL AND v_cnpj_digits <> '' THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE COALESCE(p.is_demo, FALSE) = FALSE
              AND p.perfil_comercial = v_perfil
              AND REGEXP_REPLACE(COALESCE(p.cnpj, ''), '\D', '', 'g') = v_cnpj_digits
        ) INTO v_cnpj_taken;
    END IF;

    IF v_cpf IS NOT NULL AND v_cpf_digits <> '' THEN
        SELECT EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE COALESCE(p.is_demo, FALSE) = FALSE
              AND p.perfil_comercial = v_perfil
              AND REGEXP_REPLACE(COALESCE(p.cpf, ''), '\D', '', 'g') = v_cpf_digits
        ) INTO v_cpf_taken;
    END IF;

    RETURN jsonb_build_object(
        'email_taken', v_email_taken,
        'cnpj_taken_in_perfil', v_cnpj_taken,
        'cpf_taken_in_perfil', v_cpf_taken,
        'admin_cpf_reserved', v_admin_cpf
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_cadastro_availability(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- <<< FIM: 20261129000000_separate_profile_uniqueness.sql


-- >>> INICIO: 20261130000000_paid_ads_and_pricing.sql

CREATE TABLE IF NOT EXISTS public.ad_pricing_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug VARCHAR(60) NOT NULL UNIQUE,
  nome VARCHAR(120) NOT NULL,
  tipo_alvo VARCHAR(20) NOT NULL CHECK (tipo_alvo IN ('produto', 'servico', 'ambos')),
  duracao_dias INT NOT NULL CHECK (duracao_dias >= 1),
  preco NUMERIC(15,2) NOT NULL CHECK (preco >= 0),
  descricao TEXT NOT NULL DEFAULT '',
  destaque BOOLEAN NOT NULL DEFAULT FALSE,
  ordem INT NOT NULL DEFAULT 1,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.paid_announcements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  codigo_anuncio VARCHAR(40) NOT NULL UNIQUE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES public.ad_pricing_plans(id) ON DELETE SET NULL,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('produto', 'servico')),
  titulo VARCHAR(255) NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  categoria VARCHAR(100) NOT NULL,
  valor_referencia NUMERIC(15,2),
  valor_plano_pago NUMERIC(15,2) NOT NULL CHECK (valor_plano_pago >= 0),
  duracao_dias INT NOT NULL DEFAULT 30 CHECK (duracao_dias >= 1),
  cidade VARCHAR(100) NOT NULL,
  uf VARCHAR(2) NOT NULL DEFAULT 'SP',
  contato_comercial VARCHAR(160) NOT NULL,
  link_destino VARCHAR(255),
  imagem_url TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'aguardando_pagamento' CHECK (
    status IN ('aguardando_pagamento', 'pago_em_analise', 'ativo', 'pausado', 'expirado', 'rejeitado')
  ),
  pix_txid VARCHAR(60),
  pix_copia_cola TEXT,
  pago_em TIMESTAMPTZ,
  expira_em TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_pricing_plans_ativo_ordem
  ON public.ad_pricing_plans (ativo, ordem);

CREATE INDEX IF NOT EXISTS idx_paid_announcements_status_demo
  ON public.paid_announcements (status, is_demo, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_paid_announcements_user
  ON public.paid_announcements (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_updated_at_paid_ads()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ad_pricing_plans_updated_at ON public.ad_pricing_plans;
CREATE TRIGGER trg_ad_pricing_plans_updated_at
  BEFORE UPDATE ON public.ad_pricing_plans
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_paid_ads();

DROP TRIGGER IF EXISTS trg_paid_announcements_updated_at ON public.paid_announcements;
CREATE TRIGGER trg_paid_announcements_updated_at
  BEFORE UPDATE ON public.paid_announcements
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_paid_ads();

ALTER TABLE public.ad_pricing_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paid_announcements ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.ad_pricing_plans TO anon, authenticated;
GRANT ALL ON public.ad_pricing_plans TO service_role;

GRANT SELECT ON public.paid_announcements TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.paid_announcements TO authenticated;
GRANT ALL ON public.paid_announcements TO service_role;

DROP POLICY IF EXISTS "Leitura de planos de anuncio ativos ou admin" ON public.ad_pricing_plans;
CREATE POLICY "Leitura de planos de anuncio ativos ou admin"
  ON public.ad_pricing_plans
  FOR SELECT
  USING (ativo = TRUE OR public.is_sole_master_admin());

DROP POLICY IF EXISTS "Admin Master insere planos de anuncio" ON public.ad_pricing_plans;
CREATE POLICY "Admin Master insere planos de anuncio"
  ON public.ad_pricing_plans
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_sole_master_admin());

DROP POLICY IF EXISTS "Admin Master edita planos de anuncio" ON public.ad_pricing_plans;
CREATE POLICY "Admin Master edita planos de anuncio"
  ON public.ad_pricing_plans
  FOR UPDATE
  TO authenticated
  USING (public.is_sole_master_admin())
  WITH CHECK (public.is_sole_master_admin());

DROP POLICY IF EXISTS "Admin Master remove planos de anuncio" ON public.ad_pricing_plans;
CREATE POLICY "Admin Master remove planos de anuncio"
  ON public.ad_pricing_plans
  FOR DELETE
  TO authenticated
  USING (public.is_sole_master_admin());

DROP POLICY IF EXISTS "Leitura de anuncios pagos ativos, demo ou proprios" ON public.paid_announcements;
CREATE POLICY "Leitura de anuncios pagos ativos, demo ou proprios"
  ON public.paid_announcements
  FOR SELECT
  USING (
    (status = 'ativo' AND is_demo = FALSE)
    OR is_demo = TRUE
    OR (select auth.uid()) = user_id
    OR public.is_sole_master_admin()
  );

DROP POLICY IF EXISTS "Usuario autenticado cria anuncio pago proprio" ON public.paid_announcements;
CREATE POLICY "Usuario autenticado cria anuncio pago proprio"
  ON public.paid_announcements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      (select auth.uid()) = user_id
      AND is_demo = FALSE
      AND status = 'aguardando_pagamento'
    )
    OR public.is_sole_master_admin()
  );

DROP POLICY IF EXISTS "Dono ou Admin Master atualiza anuncio pago" ON public.paid_announcements;
CREATE POLICY "Dono ou Admin Master atualiza anuncio pago"
  ON public.paid_announcements
  FOR UPDATE
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR public.is_sole_master_admin()
  )
  WITH CHECK (
    public.is_sole_master_admin()
    OR (
      (select auth.uid()) = user_id
      AND is_demo = FALSE
      AND status IN ('aguardando_pagamento', 'pago_em_analise', 'pausado')
    )
  );

DROP POLICY IF EXISTS "Dono (nao pago) ou Admin Master exclui anuncio" ON public.paid_announcements;
CREATE POLICY "Dono (nao pago) ou Admin Master exclui anuncio"
  ON public.paid_announcements
  FOR DELETE
  TO authenticated
  USING (
    public.is_sole_master_admin()
    OR (
      (select auth.uid()) = user_id
      AND is_demo = FALSE
      AND status = 'aguardando_pagamento'
    )
  );

INSERT INTO public.ad_pricing_plans (slug, nome, tipo_alvo, duracao_dias, preco, descricao, destaque, ordem, ativo)
VALUES
  ('produto_destaque_7d', 'Destaque Produto — 7 Dias', 'produto', 7, 49.90, 'Anúncio pago de produto avulso ou estoque pronto com selo patrocinado na vitrine B2B por 7 dias.', FALSE, 1, TRUE),
  ('produto_premium_30d', 'Vitrine Produto Premium — 30 Dias', 'produto', 30, 129.90, 'Exposição contínua na Home e Catálogo para cargas, kits de mercearia, bebidas e cerealistas por 30 dias.', TRUE, 2, TRUE),
  ('servico_b2b_30d', 'Anúncio Serviço B2B — 30 Dias', 'servico', 30, 149.90, 'Divulgue frete refrigerado, paletização, manutenção de câmara fria, assessoria ANVISA ou embalagens direto para compradores e indústrias.', TRUE, 3, TRUE),
  ('patrocinado_industria_30d', 'Patrocinado Master (Produtos & Serviços) — 30 Dias', 'ambos', 30, 299.90, 'Posição prioritária no topo da vitrine e no painel de oportunidades para grandes marcas, transportadoras e prestadores corporativos.', FALSE, 4, TRUE)
ON CONFLICT (slug) DO NOTHING;

-- <<< FIM: 20261130000000_paid_ads_and_pricing.sql
