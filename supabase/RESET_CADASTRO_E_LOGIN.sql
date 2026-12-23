-- ============================================================================
-- VAREJISTA ONLINE - RESET LIMPO DE CADASTRO E LOGIN + REPARO DE TRIGGER
-- Execute no Supabase SQL Editor (Dashboard -> SQL Editor -> Run).
--
-- O que este script faz:
--   1. Garante colunas essenciais em public.profiles (cpf, tipo_pessoa,
--      perfil_comercial, is_demo) e libera cnpj NULL para Pessoa Fisica / Admin.
--   2. Restaura a trigger handle_new_user() para evitar erro ao criar contas.
--   3. Zera todos os cadastros reais/de teste anteriores em auth.users e
--      public.profiles (preservando dados demo a1000000-* / p1000000-*).
-- ============================================================================

-- 1. Garantir schema mínimo de public.profiles para CPF, CNPJ e Admin Master
ALTER TABLE public.profiles
    ALTER COLUMN cnpj DROP NOT NULL;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS cpf VARCHAR(14),
    ADD COLUMN IF NOT EXISTS tipo_pessoa VARCHAR(10) NOT NULL DEFAULT 'PJ',
    ADD COLUMN IF NOT EXISTS perfil_comercial VARCHAR(30) NOT NULL DEFAULT 'comprador',
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_cpf_unique
    ON public.profiles (cpf)
    WHERE cpf IS NOT NULL;

-- 2. Restaurar função/trigger handle_new_user() compatível com CPF (PF), CNPJ (PJ) e Admin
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
    v_tipo_pessoa VARCHAR(10);
    v_perfil_comercial VARCHAR(30);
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
        WHEN COALESCE(v_meta->>'tipo_pessoa', '') = 'PF' THEN 'PF'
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

    IF v_tipo_pessoa = 'PJ' AND v_cnpj IS NULL THEN
        v_cnpj := 'PEND-' || UPPER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', ''), 1, 13));
    END IF;

    v_razao := COALESCE(NULLIF(TRIM(COALESCE(v_meta->>'razao_social', '')), ''), 'Empresa em Homologação B2B');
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

-- 3. Zerar dados reais/de teste de cadastro e login (mantendo contas/dados modelo is_demo = TRUE)
DO $$
DECLARE
    v_user_ids UUID[];
BEGIN
    SELECT ARRAY_AGG(DISTINCT id)
    INTO v_user_ids
    FROM (
        SELECT id FROM public.profiles WHERE COALESCE(is_demo, FALSE) = FALSE
        UNION
        SELECT id FROM auth.users
        WHERE LOWER(COALESCE(email, '')) NOT LIKE '%@demo.%'
          AND id NOT IN (SELECT id FROM public.profiles WHERE COALESCE(is_demo, FALSE) = TRUE)
    ) t;

    IF v_user_ids IS NOT NULL AND ARRAY_LENGTH(v_user_ids, 1) > 0 THEN
        IF to_regclass('public.dock_appointments') IS NOT NULL THEN
            DELETE FROM public.dock_appointments
            WHERE comprador_id = ANY(v_user_ids) OR fornecedor_id = ANY(v_user_ids);
        END IF;

        IF to_regclass('public.negotiation_proposals') IS NOT NULL THEN
            DELETE FROM public.negotiation_proposals
            WHERE comprador_id = ANY(v_user_ids) OR fornecedor_id = ANY(v_user_ids);
        END IF;

        IF to_regclass('public.payment_transactions') IS NOT NULL THEN
            DELETE FROM public.payment_transactions
            WHERE order_id IN (
                SELECT id FROM public.orders
                WHERE comprador_id = ANY(v_user_ids) OR fornecedor_id = ANY(v_user_ids)
            );
        END IF;

        IF to_regclass('public.fiscal_documents') IS NOT NULL THEN
            DELETE FROM public.fiscal_documents
            WHERE order_id IN (
                SELECT id FROM public.orders
                WHERE comprador_id = ANY(v_user_ids) OR fornecedor_id = ANY(v_user_ids)
            );
        END IF;

        DELETE FROM public.orders
        WHERE comprador_id = ANY(v_user_ids) OR fornecedor_id = ANY(v_user_ids);

        DELETE FROM public.bids
        WHERE comprador_id = ANY(v_user_ids);

        UPDATE public.auctions
        SET vencedor_id = NULL
        WHERE vencedor_id = ANY(v_user_ids);

        DELETE FROM public.auctions
        WHERE produto_id IN (
            SELECT id FROM public.products WHERE fornecedor_id = ANY(v_user_ids)
        );

        DELETE FROM public.products
        WHERE fornecedor_id = ANY(v_user_ids);

        IF to_regclass('public.carts') IS NOT NULL THEN
            DELETE FROM public.carts WHERE user_id = ANY(v_user_ids);
        END IF;

        IF to_regclass('public.user_documents') IS NOT NULL THEN
            DELETE FROM public.user_documents WHERE user_id = ANY(v_user_ids);
        END IF;

        DELETE FROM public.notifications WHERE user_id = ANY(v_user_ids);

        IF to_regclass('public.api_logs') IS NOT NULL THEN
            UPDATE public.api_logs SET user_id = NULL WHERE user_id = ANY(v_user_ids);
        END IF;

        IF to_regclass('public.barcode_api_logs') IS NOT NULL THEN
            UPDATE public.barcode_api_logs SET user_id = NULL WHERE user_id = ANY(v_user_ids);
        END IF;

        IF to_regclass('public.gtin_catalog_cache') IS NOT NULL THEN
            UPDATE public.gtin_catalog_cache SET criado_por = NULL WHERE criado_por = ANY(v_user_ids);
            UPDATE public.gtin_catalog_cache SET atualizado_por = NULL WHERE atualizado_por = ANY(v_user_ids);
        END IF;

        DELETE FROM public.audit_worm_logs WHERE responsavel_id = ANY(v_user_ids);
        DELETE FROM public.profiles WHERE id = ANY(v_user_ids);

        DELETE FROM auth.sessions WHERE user_id = ANY(v_user_ids);
        DELETE FROM auth.refresh_tokens
        WHERE user_id IN (SELECT x::TEXT FROM unnest(v_user_ids) AS x);
        DELETE FROM auth.identities WHERE user_id = ANY(v_user_ids);
        DELETE FROM auth.users WHERE id = ANY(v_user_ids);
    END IF;
END $$;

-- 4. Confirmação do reset
SELECT
    (SELECT COUNT(*) FROM auth.users) AS total_auth_users_restantes,
    (SELECT COUNT(*) FROM public.profiles WHERE COALESCE(is_demo, FALSE) = FALSE) AS total_perfis_reais_restantes;
