-- ==============================================================================
-- VAREJISTA ONLINE - B2B FOOD AUCTION MARKETPLACE
-- Migration: 20261129000000_separate_profile_uniqueness.sql
-- Descrição: Separa a unicidade de CNPJ e CPF por `perfil_comercial`,
-- permitindo que Comprador, Fornecedor, Anunciante, Empresa e Pessoa Física
-- possuam cadastros independentes sem colidir na trigger handle_new_user(),
-- e adiciona a RPC check_cadastro_availability para pré-checagem segura.
-- ==============================================================================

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
