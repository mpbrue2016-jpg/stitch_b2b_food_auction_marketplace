-- Migration: 20261130000000_paid_ads_and_pricing.sql
-- Cria tabela de preços de anúncios (gerenciada pelo Admin Master) e anúncios pagos (produtos/serviços) cobrados diretamente pelo Marketplace.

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

-- Policies de ad_pricing_plans (leitura pública de ativos ou Admin Master; escrita exclusiva do Admin Master)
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

-- Policies de paid_announcements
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

-- Seed inicial da Tabela de Preços de Anúncios
INSERT INTO public.ad_pricing_plans (slug, nome, tipo_alvo, duracao_dias, preco, descricao, destaque, ordem, ativo)
VALUES
  ('produto_destaque_7d', 'Destaque Produto — 7 Dias', 'produto', 7, 49.90, 'Anúncio pago de produto avulso ou estoque pronto com selo patrocinado na vitrine B2B por 7 dias.', FALSE, 1, TRUE),
  ('produto_premium_30d', 'Vitrine Produto Premium — 30 Dias', 'produto', 30, 129.90, 'Exposição contínua na Home e Catálogo para cargas, kits de mercearia, bebidas e cerealistas por 30 dias.', TRUE, 2, TRUE),
  ('servico_b2b_30d', 'Anúncio Serviço B2B — 30 Dias', 'servico', 30, 149.90, 'Divulgue frete refrigerado, paletização, manutenção de câmara fria, assessoria ANVISA ou embalagens direto para compradores e indústrias.', TRUE, 3, TRUE),
  ('patrocinado_industria_30d', 'Patrocinado Master (Produtos & Serviços) — 30 Dias', 'ambos', 30, 299.90, 'Posição prioritária no topo da vitrine e no painel de oportunidades para grandes marcas, transportadoras e prestadores corporativos.', FALSE, 4, TRUE)
ON CONFLICT (slug) DO NOTHING;
