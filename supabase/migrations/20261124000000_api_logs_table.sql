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
