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
