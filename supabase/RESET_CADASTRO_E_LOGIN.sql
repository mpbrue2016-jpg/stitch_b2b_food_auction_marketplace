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

-- 1. Garantir pgcrypto e schema mínimo de public.profiles para CPF, CNPJ e Admin Master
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

ALTER TABLE public.profiles
    ALTER COLUMN cnpj DROP NOT NULL;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS cpf VARCHAR(14),
    ADD COLUMN IF NOT EXISTS tipo_pessoa VARCHAR(10) NOT NULL DEFAULT 'PJ',
    ADD COLUMN IF NOT EXISTS perfil_comercial VARCHAR(40) NOT NULL DEFAULT 'comprador',
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_cpf_perfil_unique
    ON public.profiles (cpf, perfil_comercial)
    WHERE cpf IS NOT NULL AND COALESCE(is_demo, FALSE) = FALSE;

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_cnpj_key,
    DROP CONSTRAINT IF EXISTS profiles_cpf_key;

DROP INDEX IF EXISTS public.profiles_cnpj_key;
DROP INDEX IF EXISTS public.profiles_cpf_key;
DROP INDEX IF EXISTS public.idx_profiles_cpf_unique;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_cnpj_perfil_unique
    ON public.profiles (cnpj, perfil_comercial)
    WHERE cnpj IS NOT NULL AND COALESCE(is_demo, FALSE) = FALSE;

DO $$ BEGIN
    ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_tipo_pessoa_chk;
    ALTER TABLE public.profiles
        ADD CONSTRAINT profiles_tipo_pessoa_chk CHECK (tipo_pessoa IN ('PF', 'PJ'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_doc_required_chk;
    ALTER TABLE public.profiles
        ADD CONSTRAINT profiles_doc_required_chk
        CHECK (
            role = 'admin'::public.user_role_type
            OR (tipo_pessoa = 'PF' AND cpf IS NOT NULL AND LENGTH(TRIM(cpf)) > 0)
            OR (tipo_pessoa = 'PJ' AND cnpj IS NOT NULL AND LENGTH(TRIM(cnpj)) > 0)
        );
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- 2. Corrigir audit_worm_trigger() para aceitar extensions.digest sem quebrar signup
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

-- 3. Restaurar função/trigger handle_new_user() compatível com CPF (PF), CNPJ (PJ) e Admin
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
    v_safe_role public.user_role_type;
    v_tipo_pessoa VARCHAR(10);
    v_perfil_comercial VARCHAR(40);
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
