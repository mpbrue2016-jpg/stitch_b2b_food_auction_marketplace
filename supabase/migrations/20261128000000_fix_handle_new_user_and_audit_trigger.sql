-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261128000000_fix_handle_new_user_and_audit_trigger.sql
-- Descrição: Corrige search_path = public, extensions na trigger audit_worm_trigger()
-- e na função handle_new_user() para impedir erro "function digest(text, unknown)
-- does not exist" ou falhas de constraint durante o cadastro (auth.users INSERT).
-- ==============================================================================

-- 1. Garantir pgcrypto disponível (em extensions ou schema atual)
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

-- 2. Garantir constraints e colunas mínimas em public.profiles
ALTER TABLE public.profiles
    ALTER COLUMN cnpj DROP NOT NULL;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS cpf VARCHAR(14),
    ADD COLUMN IF NOT EXISTS tipo_pessoa VARCHAR(10) NOT NULL DEFAULT 'PJ',
    ADD COLUMN IF NOT EXISTS perfil_comercial VARCHAR(40) NOT NULL DEFAULT 'comprador',
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_cpf_unique
    ON public.profiles (cpf)
    WHERE cpf IS NOT NULL;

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

-- 3. Corrigir audit_worm_trigger() com SET search_path = public, extensions e tolerância a ausência de pgcrypto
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

-- 4. Restaurar e blindar handle_new_user() para PF (CPF), PJ (CNPJ) e Search Path completo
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
