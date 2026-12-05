# AUDITORIA GERAL E DIAGNÓSTICO COMPLETO — VAREJISTA ONLINE

**Projeto:** `stitch_b2b_food_auction_marketplace-main`  
**Data da Auditoria:** 05 de dezembro de 2026  
**Escopo:** Varredura completa de código, rotas, fluxos funcionais, banco de dados Supabase, modelo financeiro, segurança, LGPD, responsividade e build de produção (sem alteração do código-fonte da aplicação).

---

## A. DIAGNÓSTICO GERAL

### 1. Estado Atual da Plataforma
A plataforma **Varejista Online** é um marketplace B2B de alimentos, grãos, bebidas, hortifruti e higiene/limpeza construído com **Next.js 14.2.18 (App Router)**, **React 18**, **TypeScript 5.6**, **Tailwind CSS 3.4** e **Supabase (`@supabase/supabase-js` v2.50.0 + `@supabase/ssr` v0.5.2)**.

A arquitetura possui separação explícita entre **Ambiente Modelo** (sandbox/demonstrativo para visitantes e testes didáticos) e **Ambiente Original** (operação real no Supabase), além de suporte a leilão eletrônico com anti-sniping, venda direta, giro rápido (FEFO), mesa de negociações (propostas/contrapropostas), carrinho sincronizado, catálogo GTIN/EAN-13 com múltiplos provedores externos, agendamento de doca FOB, registro de documentos fiscais e trilha de auditoria WORM (SHA-256).

Na auditoria técnica executada diretamente no repositório:
* **`npm run lint`**: concluído com **0 avisos e 0 erros**.
* **`npm run build`**: concluído com sucesso (`Compiled successfully`), gerando **18 páginas de interface**, **`/_not-found` padrão**, **25 endpoints de API** (`src/app/api/**/route.ts`) e **`Middleware`** (87.8 kB).

### 2. Percentual Estimado de Conclusão: **74%**
* **Frontend & UX/UI:** **85%** (18 rotas implementadas com design consistente e suporte a desktop/tablet/mobile).
* **Banco de Dados & Migrations:** **88%** (24 tabelas modeladas em 13 migrations SQL, triggers de `updated_at` e separação `is_demo`, políticas RLS e 3 buckets de Storage).
* **Regras de Negócio & Fluxos:** **78%** (leilões, propostas, carrinho, docas e GTIN funcionais, porém com lacunas de edição de lotes e parâmetros globais hardcoded).
* **Segurança & Pagamentos Reais:** **42%** (**Bloqueio crítico**: falha grave de auto-confirmação de pagamento pelo comprador em `POST /api/pedidos`, ausência de PSP bancário real e ausência de segredos em `.env.local`).
* **Conformidade Jurídica, LGPD & Operação:** **40%** (faltam páginas formais de Termos de Uso, Política de Privacidade, canal LGPD/DPO, suporte dedicado e suíte de testes automatizados).

### 3. Nível de Preparação para Produção: **NÃO PRONTA PARA OPERAÇÃO COMERCIAL REAL**
> [!WARNING]
> **Impedimentos Críticos para Lançamento Comercial:**
> 1. **Auto-homologação de pagamento sem confirmação bancária (`POST /api/pedidos`):** O branch `orderIdToConfirm` em `src/app/api/pedidos/route.ts` permite que o próprio comprador envie qualquer código/QR no checkout e marque o pedido como `em_custodia_escrow` e a transação como `pago`, contornando `/api/webhooks/pagamento`.
> 2. **Ausência de PSP / Gateway Bancário Real:** O payload PIX (`src/lib/pix-emv.ts`) é estático (sem cobrança dinâmica em instituição financeira/BaaS) e não há disparo automático de repasse (PIX/TED D+0) aos fornecedores.
> 3. **Variáveis de Ambiente Críticas Ausentes em `.env.local`:** Estão configuradas apenas `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Faltam `SUPABASE_SERVICE_ROLE_KEY` (ou `SUPABASE_SECRET_KEY`), `PAYMENT_WEBHOOK_SECRET`, `PIX_ESCROW_KEY`, `ADMIN_EXCLUSIVE_PASSWORD`, `GEMINI_API_KEY` e tokens de provedores GTIN.
> 4. **Admin Master Hardcoded + Auto-aprovação KYC:** E-mail e CPF do administrador único estão fixos no código (`src/lib/auth-admin.ts`), e novos cadastros em `src/app/api/auth/cadastro/route.ts` recebem `status_aprovacao: 'aprovado'` e limite inicial de R$ 50.000 sem análise prévia de documentos.
> 5. **Falta de Páginas Legais e de Erro Customizadas:** Não existem `/termos-de-uso`, `/politica-de-privacidade`, `/lgpd`, `/produtos/[id]/editar`, nem `not-found.tsx` / `error.tsx` customizados.

---

## B. INVENTÁRIO DE PÁGINAS

### 1. Páginas Prontas (17 páginas)
Todas compilaram sem erros no build e possuem integração ativa com APIs e/ou Supabase:

| Rota | Arquivo | Acesso | Integrações Observadas |
| :--- | :--- | :--- | :--- |
| **`/`** | `src/app/page.tsx` | Público | `/api/lotes`, `/api/categorias`, `HomeBannerCarousel`, `BidModal`, `AIAssistantWidget`, Supabase Realtime |
| **`/cadastro`** | `src/app/cadastro/page.tsx` | Visitante | `/api/auth/cadastro`, `/api/cnpj` (BrasilAPI/ReceitaWS), `/api/upload` (`kyc-docs`), Supabase Auth |
| **`/login`** | `src/app/login/page.tsx` | Visitante | Supabase Auth (`comprador`/`fornecedor`) e `/api/auth/admin-login` (`admin`) |
| **`/recuperar-senha`** | `src/app/recuperar-senha/page.tsx` | Visitante | `supabase.auth.resetPasswordForEmail` com redirect para `/redefinir-senha` |
| **`/redefinir-senha`** | `src/app/redefinir-senha/page.tsx` | Recuperação | `supabase.auth.onAuthStateChange` (`PASSWORD_RECOVERY`) e `updateUser` |
| **`/catalogo`** | `src/app/catalogo/page.tsx` | Público | `/api/lotes`, `/api/categorias`, carrinho, `BidModal`, filtros FEFO/categoria, Supabase Realtime |
| **`/leiloes`** | `src/app/leiloes/page.tsx` | Público | `/api/lances`, `/api/categorias`, `BidModal`, abas ao vivo/finalizados, Supabase Realtime |
| **`/leiloes/[id]`** | `src/app/leiloes/[id]/page.tsx` | Público / Comprador | `/api/lances` (GET/POST), `/api/propostas` (POST), `/api/categorias`, carrinho, Realtime em `bids`/`auctions` |
| **`/carrinho`** | `src/app/carrinho/page.tsx` | Comprador | `/api/carrinho`, `/api/comissoes`, `localStorage`, redirecionamento para `/checkout?fromCart=1` |
| **`/pedidos`** | `src/app/pedidos/page.tsx` | Comprador / Fornecedor | `/api/pedidos` (GET/PATCH), `/api/docas` (GET/POST), `/api/fiscal` (GET/POST), termo de arremate |
| **`/negociacoes`** | `src/app/negociacoes/page.tsx` | Comprador / Fornecedor | `/api/propostas` (GET/PATCH: aceitar, recusar, contrapropor), redirect para checkout |
| **`/produtos/novo`** | `src/app/produtos/novo/page.tsx` | Fornecedor / Admin | `/api/gtin` (busca EAN/DUN + edição catálogo), `/api/upload` (`lot-images`), `/api/lotes` (POST), `/api/ai` |
| **`/painel/comprador`** | `src/app/painel/comprador/page.tsx` | Comprador | `/api/lotes`, `/api/pedidos`, `/api/categorias`, `CompanyProfileAndKycCard`, `NotificationsInboxCard`, `/api/upload` |
| **`/painel/fornecedor`** | `src/app/painel/fornecedor/page.tsx` | Fornecedor | `/api/lotes` (GET/PATCH: encerrar, reativar, prorrogar +24h), `/api/pedidos`, `/api/docas`, KYC upload |
| **`/painel/admin`** | `src/app/painel/admin/page.tsx` | Admin Master | `/api/admin/overview`, `/api/admin/modelos`, `/api/admin/documentos`, `/api/admin/configuracoes`, `/api/admin/gtin`, `/api/admin/health`, `/api/banners`, `CommissionCalculator` |
| **`/painel/comissoes`** | `src/app/painel/comissoes/page.tsx` | Admin / Modelo | `/api/pedidos`, `CommissionCalculator` (`/api/comissoes`), exportação CSV |
| **`/governanca`** | `src/app/governanca/page.tsx` | Público | Server Component lendo `system_settings`, `categories` e `audit_worm_logs` do Supabase |

### 2. Páginas Parcialmente Prontas (1 página)
* **`/checkout`** (`src/app/checkout/page.tsx`):
  * **O que funciona:** Carregamento de lote único, retomada por `orderId`, checkout multi-lote vindo do carrinho, cálculo de split via `/api/comissoes`, renderização de QR Code SVG local (`qrcode.react`), simulação completa no Ambiente Modelo e geração de ordem `aguardando_pagamento` via `/api/pedidos`.
  * **Pendências / Riscos:** Mantém `PixQrScanner` e botão `"Confirmar Depósito e Homologar Arremate"` acionando `POST /api/pedidos` (`orderIdToConfirm`), permitindo auto-aprovação do pagamento no cliente sem confirmação bancária real, além de exibir dados estáticos de conta TED fictícia (`Banco do Brasil / Ag 1800-4 / CC 92040-1`).

### 3. Páginas com Erros ou Tratamento Ausente
* Não foram detectados erros de compilação ou runtime estático nas 18 rotas existentes.
* **Lacuna de erro global:** Não existem `src/app/not-found.tsx` nem `src/app/error.tsx`; o sistema utiliza apenas o `/_not-found` padrão do Next.js.

### 4. Páginas Inexistentes / Ausentes (12 páginas mapeadas)

| Página Ausente | Objetivo | Funcionalidades Necessárias | Perfil de Acesso | Integrações Necessárias | Prioridade |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **`/termos-de-uso`** | Contrato de adesão e regras comerciais/jurídicas do leilão | Texto legal completo, regras de no-show, multas, custódia e aceite obrigatório no cadastro | Público / Todos | Registro de versão e aceite em `profiles` | **Alta** |
| **`/politica-de-privacidade`** | Transparência sobre coleta e uso de dados pessoais/empresariais | Detalhamento de bases legais, cookies, retenção fiscal/WORM e compartilhamento | Público / Todos | Banner/preferências de cookies | **Alta** |
| **`/lgpd`** | Canal oficial de direitos do titular (Art. 18 da LGPD) | Identificação do DPO/Encarregado, formulário de acesso/correção/eliminação e protocolo | Titulares de dados | API de tickets + `audit_worm_logs` | **Alta** |
| **`/produtos/[id]/editar`** | Edição de lotes e correção cadastral antes da homologação | Alteração de título, descrição, fotos, validade, lance inicial e arremate imediato | Fornecedor dono / Admin | `PATCH /api/lotes` estendido + `/api/upload` | **Alta** |
| **`not-found.tsx` e `error.tsx`** | Tratamento visual padronizado de erros 404 e 500 | Mensagem clara em PT-BR e atalhos para `/` e `/catalogo` | Público / Todos | App Router Next.js | **Alta** |
| **`/suporte`** | Central de atendimento e FAQ operacional B2B | Base de conhecimento, abertura de chamado de disputa/logística e SLA | Todos autenticados | Tabela/API de chamados ou Helpdesk | **Média** |
| **`/notificacoes`** | Histórico completo de alertas operacionais | Paginação, filtros (lido/não lido, lances, pedidos, docas) e marcação em lote | Autenticados | `/api/notificacoes` (expandir paginação) | **Média** |
| **`/perfil`** (ou `/configuracoes`) | Gestão centralizada de conta e dados bancários | Alteração de senha, dados da empresa, chaves PIX/conta bancária para repasse do fornecedor | Comprador / Fornecedor | `/api/auth/perfil` + Supabase Auth | **Média** |
| **`/carteira`** (ou `/financeiro`) | Extrato financeiro e conciliação de repasses | Saldo em custódia, valores a receber, repasses D+0 liquidados, estornos e comprovantes SPI | Fornecedor / Admin | `/api/pedidos` + `payment_transactions` + PSP | **Média** |
| **`/fretes`** | Cotação e gestão de transporte CIF/fracionado | Calculadora por CEP/peso/paletes e rastreio de transportadora | Comprador / Fornecedor | API de transportadoras/frete | **Baixa** |
| **`/mensagens`** | Chat auditado entre comprador e fornecedor | Troca de mensagens vinculada a lote/pedido com bloqueio de contato externo pré-arremate | Comprador / Fornecedor | Nova tabela `messages` + Realtime | **Baixa** |
| **`/relatorios`** | Exportação gerencial e contábil | Relatórios de compras, vendas, impostos, comissões e giro FEFO por período (CSV/PDF) | Comprador / Fornecedor / Admin | Queries agregadas Supabase | **Baixa** |

---

## C. FUNCIONALIDADES

### 1. Funcionando
* **Separação Ambiente Modelo vs. Original:** Isolamento consistente via `is_demo` no backend e `EnvironmentProvider` no frontend, impedindo que usuários comuns alterem ou negociem lotes demonstrativos.
* **Cadastro e Enriquecimento de CNPJ/CPF:** Validação matemática de CPF/CNPJ (`src/lib/security.ts`), consulta automática na Receita Federal via BrasilAPI/ReceitaWS (`src/app/api/cnpj/route.ts`) e proteção contra auto-cadastro `admin`.
* **Motor de Leilões ao Vivo:** Listagem, sala de pregão com atualização via Supabase Realtime, validação de incremento mínimo, bloqueio de lance no próprio lote e prorrogação anti-sniping (+3 min).
* **Mesa de Negociações (`/api/propostas`):** Envio de proposta, contraproposta, aceite e recusa com atualização em tempo real.
* **Carrinho Persistente (`/api/carrinho`):** Sincronização entre `localStorage` e tabelas `carts`/`cart_items` para usuários logados.
* **Catálogo GTIN / Código de Barras (`/api/gtin`):** Validação GS1 (EAN-8/13/14/UPC-A), rate limit por IP/usuário, cache em memória + Supabase (`gtin_catalog_cache`) e fallback manual.
* **Gestão de Docas FOB (`/api/docas`) e Documentos Fiscais (`/api/fiscal`):** Agendamento com placa/motorista/passe SHA-256 e vinculação de NF-e/DANFE/MDF-e/CT-e.
* **Upload e Armazenamento (`POST /api/upload`):** Envio para buckets `kyc-docs`, `lot-images` e `banners`, com validação de MIME e tamanho (5 MB/10 MB) e URLs assinadas para KYC.

### 2. Incompletas
* **Fluxo de Pagamento e Liquidação Escrow:** Cria cobrança PIX EMV estática e registra `payment_transactions`, mas não possui integração ativa com PSP nem automação de transferência/split ao fornecedor na liberação.
* **Adoção de `system_settings` pelo Backend:** Os parâmetros configuráveis pelo Admin (`/api/admin/configuracoes`) não são consumidos dinamicamente nos endpoints críticos:
  * `src/app/api/lances/route.ts` usa janela fixa de `3` minutos e exige `statusAprovacao === 'aprovado'` fixo, ignorando `anti_sniping_janela_minutos` e `exigir_kyc_aprovado_para_lance`.
  * `src/lib/commission-engine.ts` usa taxa bancária fixa de `R$ 3,85`, divergindo do padrão `taxa_escrow_bancaria_fixa` (`R$ 15,00`) exibido em `system_settings` e `/governanca`.
  * `src/app/api/lotes/route.ts` não valida `validade_minima_lote_dias` (`15` dias).
* **Gestão de Estoque / Lotes pelo Fornecedor:** Permite encerrar, reativar e estender prazo (+24h), mas não permite editar quantidade de caixas, preço, validade ou fotos após criação.
* **Aprovação KYC e Limite de Crédito:** `src/app/api/auth/cadastro/route.ts` define `status_aprovacao: 'aprovado'` e `limite_credito_escrow: 50000` automaticamente no cadastro, tornando ineficaz a trava de KYC antes da análise de documentos.

### 3. Não Implementadas
* **Integração real com PSP/BaaS** (emissão de QR Code PIX dinâmico, conciliação automática, webhook bancário real e split D+0/transferência).
* **Estorno financeiro automático** (`refund_escrow` apenas bloqueia com 409 esperando webhook externo).
* **Cotação e contratação de frete CIF / transportadoras**.
* **Mensageria/chat interno** entre comprador e fornecedor.
* **Testes automatizados** (unitários, integração ou E2E).

### 4. Com Falhas / Inconsistências
* **Contradição de Segurança no Checkout:** `PATCH /api/pedidos` bloqueia `release_escrow` e `refund_escrow` exigindo webhook autenticado, mas `POST /api/pedidos` (`orderIdToConfirm`) e `src/app/checkout/page.tsx` ainda permitem que o comprador confirme o próprio depósito clicando no botão ou escaneando qualquer string no `PixQrScanner`.
* **Concorrência de Lances (`POST /api/lances`):** A leitura do `lance_atual`, inserção em `bids` e atualização em `auctions` não ocorrem dentro de transação atômica/RPC com lock (`FOR UPDATE`), permitindo condição de corrida em lances simultâneos.
* **Endpoint de IA Desprotegido (`POST /api/ai`):** Não verifica autenticação nem aplica rate limiting, permitindo abuso da cota de `GEMINI_API_KEY`; além disso, `src/lib/gemini.ts` referencia o identificador de modelo `'gemini-4-hydrogen'`, que deve ser validado contra os modelos suportados pela SDK/API em produção.

---

## D. BANCO DE DADOS E INTEGRAÇÕES

### 1. Situação do Supabase
* **Tabelas (24 modeladas em 13 migrations):** `profiles`, `categories`, `subcategories`, `products`, `auctions`, `bids`, `commission_rules`, `orders`, `payment_transactions`, `negotiation_proposals`, `dock_appointments`, `fiscal_documents`, `home_banners`, `user_documents`, `gtin_catalog_cache`, `barcode_api_quotas`, `barcode_api_logs`, `system_settings`, `audit_worm_logs`, `webhooks_logs`, `api_logs`, `notifications`, `carts`, `cart_items`.
* **Triggers e RLS:** Triggers de `updated_at`, prevenção de mistura `is_demo` vs. real (`20261120000000`), restrição de admin único (`20261121000000`) e RLS habilitado em tabelas principais.
* **Storage:** 3 buckets configurados nas migrations (`kyc-docs` privado, `lot-images` público, `banners` público).
* **Edge Functions:** Não existem (`supabase/functions` ausente); toda a lógica server-side roda nos Route Handlers Next.js.
* **Dependência de `SUPABASE_SERVICE_ROLE_KEY`:** Sem essa chave no `.env.local`, operações administrativas, webhook de pagamento (`/api/webhooks/pagamento` retorna 503), cadastro via Admin API e leitura de buckets privados ficam degradados ou indisponíveis.

### 2. Situação das APIs (25 endpoints)
* **Admin (6):** `/api/admin/configuracoes`, `/api/admin/documentos`, `/api/admin/gtin`, `/api/admin/health`, `/api/admin/modelos`, `/api/admin/overview` — todos protegem acesso via `isAuthorizedAdminProfile` (exceto `/api/admin/documentos` GET que também libera ao dono do documento).
* **Auth & Perfil (3):** `/api/auth/admin-login`, `/api/auth/cadastro`, `/api/auth/perfil`.
* **Marketplace & Core (11):** `/api/banners`, `/api/carrinho`, `/api/categorias`, `/api/comissoes`, `/api/docas`, `/api/fiscal`, `/api/gtin`, `/api/lances`, `/api/lotes`, `/api/notificacoes`, `/api/pedidos`, `/api/propostas`, `/api/upload` (totalizando 13 endpoints operacionais).
* **Integrações & Webhooks (3):** `/api/ai`, `/api/cnpj`, `/api/webhooks/pagamento`.

### 3. Situação dos Pagamentos
* **Estado:** **Não operacional para dinheiro real.**
* Sem `PIX_ESCROW_KEY` e `PAYMENT_WEBHOOK_SECRET` no ambiente, `POST /api/pedidos` e `POST /api/webhooks/pagamento` retornam HTTP `503`. Mesmo preenchidas, a geração é apenas de BR Code estático (`src/lib/pix-emv.ts`), sem cobrança dinâmica por API de banco/PSP, sem expiração gerida pelo PSP e sem repasse financeiro automatizado.

### 4. Situação das Integrações Externas
* **Consulta CNPJ (`/api/cnpj`):** Funcional usando **BrasilAPI** e fallback **ReceitaWS** (públicas, sujeitas a rate limit externo).
* **Consulta GTIN (`/api/gtin`):** Preparada para **OSCBR**, **SI5 Global** e **Kodebar** com failover e controle de franquias em DB, porém **sem tokens configurados** no `.env.local`.
* **Cache Redis (Upstash):** Opcional em `src/lib/gtin-cache.ts`; não configurado em `.env.local` (usa fallback em memória do processo Node).
* **Gemini AI (`/api/ai`):** Implementado com `@google/genai`, **sem `GEMINI_API_KEY` configurada** no `.env.local`.

---

## E. SEGURANÇA

### 1. Vulnerabilidades Encontradas

| Severidade | Local | Descrição da Vulnerabilidade | Risco |
| :---: | :--- | :--- | :--- |
| **CRÍTICA** | `src/app/api/pedidos/route.ts` (L184–254) e `src/app/checkout/page.tsx` | Comprador autenticado pode chamar `POST /api/pedidos` com `orderIdToConfirm` e marcar o próprio pedido como `em_custodia_escrow` e `payment_transactions.status = 'pago'` sem validação bancária. | Fraude financeira direta: liberação de agendamento de doca e homologação de arremate sem pagamento real. |
| **CRÍTICA** | `.env.local` e ambiente de execução | Ausência de `SUPABASE_SERVICE_ROLE_KEY`, `PAYMENT_WEBHOOK_SECRET`, `PIX_ESCROW_KEY` e `ADMIN_EXCLUSIVE_PASSWORD`. | Quebra de webhooks, cadastro administrativo e falhas de fallback RLS em produção. |
| **ALTA** | `src/lib/auth-admin.ts` e `src/middleware.ts` (L126–143) | Identidade do Admin Master (`mpbrue2016@gmail.com` / CPF `115.670.258-54`) hardcoded no código, com fallback por e-mail caso o perfil no banco não possua CPF ou registro. | Acoplamento operacional, impossibilidade de múltiplos operadores/auditoria por usuário e dependência de um único e-mail fixo. |
| **ALTA** | `src/app/api/ai/route.ts` | Endpoint `POST /api/ai` não exige sessão autenticada nem aplica rate limiting. | Consumo abusivo e não autorizado da cota paga da `GEMINI_API_KEY` por terceiros. |
| **MÉDIA** | `src/app/api/auth/cadastro/route.ts` (L241–242) | Todo novo cadastro recebe automaticamente `status_aprovacao: 'aprovado'` e `limite_credito_escrow: 50000` (comprador). | Contorna a validação documental (KYC) antes da participação em pregões reais. |
| **MÉDIA** | `src/app/api/lances/route.ts` (L239–327) | Falta de transação atômica/lock otimista ao registrar lance e atualizar `auctions.lance_atual`. | Condição de corrida em lances simultâneos na reta final do pregão. |
| **MÉDIA** | `src/app/api/webhooks/pagamento/route.ts` | Autenticação apenas via segredo estático em header (`x-webhook-secret` / `Bearer`), sem verificação de assinatura HMAC do payload e timestamp. | Risco de replay attack caso o segredo vaze em logs/proxies. |
| **BAIXA** | `next.config.mjs` (L95–97) | `images.remotePatterns` permite `hostname: '**'` em HTTPS. | Amplia superfície de otimização de imagens externas via `/_next/image`. |
| **BAIXA** | `src/app/api/upload/route.ts` | Validação baseada apenas no `Content-Type`/MIME declarado, sem inspeção de magic bytes. | Upload de arquivos mascarados por extensão/MIME incorreto. |

### 2. Recomendações de Segurança
1. **Remover imediatamente** o fluxo de auto-confirmação `orderIdToConfirm` em `POST /api/pedidos` e o botão/scanner de auto-homologação em `src/app/checkout/page.tsx` para o Ambiente Original, mantendo a confirmação exclusiva via webhook autenticado do PSP.
2. **Exigir autenticação e rate limit** em `POST /api/ai` (e revisar a chave/modelo Gemini).
3. **Mover credenciais do Admin Master** para variáveis de ambiente e adotar tabela/roles administrativas auditáveis com MFA/2FA.
4. **Iniciar novos cadastros reais com KYC pendente** (`status_aprovacao: 'pendente'` ou `'em_analise'`, limite inicial `0` até aprovação de documentos) quando `exigir_kyc_aprovado_para_lance` estiver ativo.
5. **Criar função RPC transacional no PostgreSQL** para registro atômico de lances (`FOR UPDATE` na linha de `auctions`).
6. **Validar assinatura HMAC-SHA256 + janela de timestamp** nos webhooks de pagamento e restringir `images.remotePatterns` aos domínios confiáveis (Supabase Storage e CDN oficial).

---

## F. PLANO DE EXECUÇÃO

### FASE 1 — Problemas Críticos e Segurança (Prioridade Imediata)
1. Remover o bypass de auto-confirmação (`orderIdToConfirm`) em `src/app/api/pedidos/route.ts` e remover o scanner/botão de auto-confirmação de pagamento no Ambiente Original em `src/app/checkout/page.tsx`.
2. Configurar com segurança todas as variáveis de ambiente obrigatórias no servidor/hospedagem (`SUPABASE_SERVICE_ROLE_KEY`, `PAYMENT_WEBHOOK_SECRET`, `PIX_ESCROW_KEY`, `ADMIN_EXCLUSIVE_PASSWORD`, `GEMINI_API_KEY`).
3. Proteger `POST /api/ai` com autenticação e rate limiting, e restringir `images.remotePatterns` em `next.config.mjs`.
4. Desacoplar a identidade do Admin Master do código-fonte (`src/lib/auth-admin.ts`) para variáveis de ambiente e eliminar auto-aprovação KYC com limite de R$ 50.000 no cadastro.
5. Tornar o registro de lances (`POST /api/lances`) atômico via RPC no PostgreSQL e criar as páginas globais `src/app/not-found.tsx` e `src/app/error.tsx`.

### FASE 2 — Páginas e Funcionalidades Ausentes
1. Publicar páginas jurídicas obrigatórias: `/termos-de-uso`, `/politica-de-privacidade` e `/lgpd`, adicionando aceite formal com registro de versão e data no `/cadastro`.
2. Implementar `/produtos/[id]/editar` e expandir `PATCH /api/lotes` para edição completa de lotes antes de receberem lances/homologação.
3. Criar páginas dedicadas de `/perfil` (incluindo dados bancários/chave PIX de repasse), `/notificacoes`, `/carteira` e `/suporte`.
4. Conectar `system_settings` dinamicamente aos endpoints de lances, lotes e `commission-engine.ts` para eliminar valores hardcoded divergentes.

### FASE 3 — Integrações, Pagamentos e Regras Comerciais
1. Contratar e integrar um PSP/BaaS homologado pelo Banco Central (ex.: Asaas, Efí, Stark Bank, BTG ou Pagar.me) para emissão de **PIX Dinâmico** com expiração e **split/repasse automático D+0**.
2. Atualizar `/api/webhooks/pagamento` para validar assinatura HMAC-SHA256 nativa do PSP escolhido, com conciliação idempotente de `pix.confirmed`, `pix.refunded` e `escrow.released`.
3. Integrar cotação de frete CIF (além da retirada FOB em doca) e habilitar tokens reais de provedores GTIN (OSCBR / SI5 / Kodebar) + Upstash Redis.

### FASE 4 — Melhorias Visuais, Testes e Preparação para Produção
1. Adaptar tabelas extensas (`/pedidos`, `/painel/comissoes`, `/painel/fornecedor`, `/painel/admin`) para visualização em cards empilhados em smartphones (`< 640px`).
2. Implementar suíte automatizada de testes (unitários para `commission-engine.ts`, `pix-emv.ts`, `security.ts` e E2E com Playwright cobrindo cadastro, lance, proposta, checkout, webhook e doca).
3. Aplicar checklist final de produção: aplicar todas as 13 migrations no Supabase de produção, verificar buckets e políticas RLS, configurar observabilidade (Sentry/logs estruturados) e realizar bateria de homologação em staging antes do go-live.
