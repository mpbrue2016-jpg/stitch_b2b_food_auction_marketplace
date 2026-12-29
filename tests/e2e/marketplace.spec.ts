import { test, expect } from '@playwright/test';

test.describe('Varejista Online — Validação E2E no Navegador', () => {
  test('Home, páginas jurídicas, suporte e página 404 carregam sem erros críticos', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page).toHaveTitle(/Varejista Online/i);
    await expect(page.getByRole('button', { name: 'MODELO' })).toBeVisible();

    const publicRoutes = [
      { path: '/termos-de-uso', heading: /Termos de Uso/i },
      { path: '/politica-de-privacidade', heading: /Política de Privacidade/i },
      { path: '/lgpd', heading: /Direitos LGPD/i },
      { path: '/suporte', heading: /Suporte ao Varejista/i },
      { path: '/governanca', heading: /Centro de Governança/i },
    ];

    for (const route of publicRoutes) {
      const response = await page.goto(route.path);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { name: route.heading }).first()).toBeVisible();
    }

    const notFoundRes = await page.goto('/rota-inexistente-auditoria-e2e');
    expect(notFoundRes?.status()).toBe(404);
    await expect(page.getByText(/Erro 404/i)).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('Catálogo, carrinho e checkout simulado no Ambiente Modelo concluem fluxo completo', async ({ page }) => {
    await page.goto('/catalogo');
    await expect(page.getByRole('heading', { name: /Catálogo/i }).first()).toBeVisible();

    const addToCartBtn = page.getByRole('button', { name: 'Adicionar lote ao carrinho' }).first();
    await expect(addToCartBtn).toBeVisible({ timeout: 15_000 });
    await addToCartBtn.click();

    await page.goto('/carrinho');
    await expect(page.getByRole('heading', { name: /Carrinho/i }).first()).toBeVisible();

    const checkoutBtn = page.getByRole('button', { name: /Simular Checkout Escrow/i });
    await expect(checkoutBtn).toBeVisible();
    await checkoutBtn.click();

    await expect(page).toHaveURL(/\/checkout\?fromCart=1/);
    await expect(page.getByText(/SIMULAÇÃO — AMBIENTE MODELO/i).first()).toBeVisible();
    await expect(page.locator('svg').first()).toBeVisible();

    const simulateBtn = page.getByRole('button', { name: /Simular Confirmação Escrow/i });
    await expect(simulateBtn).toBeVisible();
    await simulateBtn.click();

    await expect(page.getByText(/Simulação de Custódia Concluída!/i)).toBeVisible();
  });

  test('Simulador de Frete (/fretes) calcula FOB e CIF via API', async ({ page }) => {
    await page.goto('/fretes');
    await expect(page.getByRole('heading', { name: /Cotação Estimada de Frete/i })).toBeVisible();

    await page.getByRole('button', { name: /Calcular Estimativas de Frete/i }).click();

    await expect(page.getByText(/Retirada FOB na Doca/i)).toBeVisible();
    await expect(page.getByText(/CIF Transportadora Fracionada/i)).toBeVisible();
    await expect(page.getByText(/CIF Carga Fechada/i)).toBeVisible();
  });

  test('Proteção de rotas e bloqueio de endpoints sensíveis sem autenticação', async ({ page, request }) => {
    await page.goto('/painel/admin');
    await expect(page).toHaveURL(/\/login\?tab=admin/);

    await page.goto('/perfil');
    await expect(page.getByRole('link', { name: /Entrar na Conta/i })).toBeVisible();

    const aiRes = await request.post('/api/ai', {
      data: { prompt: 'Teste não autenticado' },
    });
    expect(aiRes.status()).toBe(401);

    const confirmRes = await request.post('/api/pedidos', {
      data: { orderIdToConfirm: '00000000-0000-0000-0000-000000000001' },
    });
    expect(confirmRes.status()).toBe(401);

    const authConfigRes = await request.get('/api/auth/config');
    expect(authConfigRes.status()).toBe(200);
    const authConfig = await authConfigRes.json();
    expect(authConfig.configured).toBe(true);
    await expect(page.locator('body')).not.toContainText('Ambiente Supabase não configurado');

    const healthRes = await request.get('/api/health');
    expect(healthRes.status()).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.ok).toBe(true);
    expect(healthJson.supabaseConfigured).toBe(true);

    const adminControlGet = await request.get('/api/admin/controle');
    expect(adminControlGet.status()).toBe(401);
    const adminControlPatch = await request.patch('/api/admin/controle', {
      data: { entity: 'profile', id: '00000000-0000-0000-0000-000000000001', action: 'suspender' },
    });
    expect(adminControlPatch.status()).toBe(401);

    const bannersAll = await request.get('/api/banners?env=all');
    expect(bannersAll.status()).toBe(200);
    const bannersAllJson = await bannersAll.json();
    expect(Array.isArray(bannersAllJson.banners)).toBe(true);
    expect(bannersAllJson.banners.length).toBeGreaterThan(0);
  });

  test('Layout Mobile (390x844) sem overflow horizontal e menu drawer funcional', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });
    expect(hasHorizontalOverflow).toBe(false);

    const menuButton = page.getByRole('button', { name: 'Abrir menu' });
    await expect(menuButton).toBeVisible();
    await menuButton.click();
    await expect(page.getByRole('button', { name: /Abrir Tutorial/i })).toBeVisible();

    await page.goto('/carteira');
    const walletOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });
    expect(walletOverflow).toBe(false);
  });

  test('Cadastro e Login validam CPF e CNPJ com feedback imediato e bloqueiam dígitos inválidos', async ({ page }) => {
    await page.goto('/login');
    const docField = page.getByPlaceholder('000.000.000-00 ou 00.000.000/0001-00');
    await docField.fill('11111111111');
    await expect(page.getByText(/CPF inválido/i)).toBeVisible();

    await docField.fill('11222333000181');
    await expect(page.getByText(/CNPJ válido/i)).toBeVisible();

    await page.goto('/cadastro');
    await page.getByRole('button', { name: /Pessoa Física \(CPF\)/i }).first().click();
    const cpfCadastro = page.getByPlaceholder('000.000.000-00');
    await cpfCadastro.fill('12345678900');
    await expect(page.getByText(/CPF inválido/i)).toBeVisible();

    await cpfCadastro.fill('52998224725');
    await expect(page.getByText(/CPF válido/i)).toBeVisible();

    await page.goto('/painel/admin?env=modelo');
    await expect(
      page.getByRole('heading', { name: /Painel Administrativo Master/i })
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Controle Total do Banco de Dados/i })
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Gestão de Banners Rotativos da Home/i })
    ).toBeVisible();
  });

  test('Cadastro bloqueia senha fraca na API e bloqueia CNPJ BAIXADO na Receita Federal', async ({
    page,
    request,
  }) => {
    const weakRes = await request.post('/api/auth/cadastro', {
      data: {
        tipoPessoa: 'PF',
        perfilComercial: 'comprador',
        email: 'teste.seguranca@empresa.com.br',
        password: '123',
        razaoSocial: 'Comprador Teste Segurança',
        cpf: '52998224725',
        cidade: 'São Paulo',
        uf: 'SP',
        aceitouTermos: true,
      },
    });
    expect(weakRes.status()).toBe(400);
    const weakJson = await weakRes.json();
    expect(weakJson.error).toMatch(/Comprimento insuficiente|caracteres/i);
    expect(Array.isArray(weakJson.motivos)).toBe(true);
    expect(weakJson.motivos.length).toBeGreaterThanOrEqual(4);

    await page.route('**/api/cnpj**', async (route) => {
      await route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({
          error:
            'CNPJ bloqueado para cadastro: situação "BAIXADA" na Receita Federal. Apenas empresas com situação cadastral ATIVA podem operar no Varejista Online.',
          reason: 'inactive_status',
          motivos: [
            'Situação cadastral na Receita Federal: BAIXADA.',
            'Motivo oficial registrado na Receita Federal: EXTINCAO POR ENCERRAMENTO.',
          ],
          verified: false,
          eligible: false,
          situacaoCadastral: 'BAIXADA',
          razaoSocial: 'EMPRESA BAIXADA EXEMPLO LTDA',
        }),
      });
    });

    await page.goto('/cadastro');
    await expect(page.getByText(/Força da Senha:/i)).toBeVisible();

    const cnpjInput = page.getByPlaceholder('00.000.000/0001-00');
    await cnpjInput.fill('11222333000181');
    await page.getByRole('button', { name: /Validar CNPJ/i }).click();

    await expect(page.getByText(/Validação Receita Federal Reprovada/i)).toBeVisible();
    await expect(page.getByText(/EXTINCAO POR ENCERRAMENTO/i)).toBeVisible();
    await expect(page.getByText(/CNPJ Regularizado/i)).toHaveCount(0);

    // Preenche dados PF e valida Termos de Uso + Política de Privacidade retornando ao cadastro com dados preservados
    await page.getByRole('button', { name: /Pessoa Física \(CPF\)/i }).first().click();
    await page.getByPlaceholder('000.000.000-00').fill('52998224725');
    await page.getByPlaceholder('Seu nome completo').fill('João Carlos da Silva B2B');
    await page.getByPlaceholder('contato@suaempresa.com.br').fill('joao.b2b@mercado.com.br');
    await page.getByPlaceholder('(11) 99999-0000').fill('11988887777');

    await page.getByRole('link', { name: 'Termos de Uso', exact: true }).click();
    await expect(page).toHaveURL(/\/termos-de-uso/);
    await expect(page.getByText(/João Carlos da Silva B2B/i)).toBeVisible();
    await page.getByRole('button', { name: /Validar Termos de Uso e Voltar ao Meu Cadastro/i }).click();

    await expect(page).toHaveURL(/\/cadastro\?docValidado=termos/);
    await expect(page.getByPlaceholder('Seu nome completo')).toHaveValue('João Carlos da Silva B2B');
    await expect(page.getByPlaceholder('contato@suaempresa.com.br')).toHaveValue('joao.b2b@mercado.com.br');
    await expect(page.getByText(/Termos de Uso: Validado/i)).toBeVisible();

    await page.getByRole('link', { name: 'Política de Privacidade (LGPD)', exact: true }).click();
    await expect(page).toHaveURL(/\/politica-de-privacidade/);
    await page
      .getByRole('button', { name: /Validar Política de Privacidade \(LGPD\) e Voltar ao Meu Cadastro/i })
      .click();

    await expect(page).toHaveURL(/\/cadastro\?docValidado=privacidade/);
    await expect(page.getByPlaceholder('000.000.000-00')).toHaveValue('529.982.247-25');
    await expect(page.getByText(/Política de Privacidade \(LGPD\): Validada/i)).toBeVisible();

    // Tenta enviar com senha fraca e valida exibição detalhada dos motivos
    await page.getByPlaceholder('Ex: Varejista#2026').fill('123');
    await page.getByPlaceholder('Repita a senha forte').fill('456');
    await page.getByRole('button', { name: /Criar Minha Conta Oficial no Ambiente Original/i }).click();

    await expect(
      page.getByText(/Foram encontradas .* pendência\(s\) na validação/i)
    ).toBeVisible();
    await expect(page.getByText(/Comprimento insuficiente/i)).toBeVisible();
    await expect(page.getByText(/Falta pelo menos 1 letra maiúscula/i)).toBeVisible();
    await expect(page.getByText(/A confirmação de senha está vazia ou não coincide/i)).toBeVisible();

    await page.goto('/cadastro?tipo=fornecedor');
    await expect(page.getByText(/Cadastro Independente: Fornecedor/i)).toBeVisible();
    await expect(page.getByText(/Perfil Vendedor \/ Fornecedor/i)).toBeVisible();
  });

  test('Painel do Vendedor e Cadastro de Produtos validam logística Pequeno Mercado vs Indústria', async ({
    page,
  }) => {
    await page.goto('/painel/fornecedor');
    const liquidarLink = page.getByRole('link', { name: /Liquidar Estoque Parado/i }).first();
    await expect(liquidarLink).toBeVisible();
    await liquidarLink.click();

    await expect(page).toHaveURL(/\/produtos\/novo\?modelo=pequeno_mercado/);
    await expect(
      page.getByText(/Fluxo Logístico Modelo Pequeno \(Estoque Parado de Loja \/ Mercado\)/i)
    ).toBeVisible();
    await expect(page.getByText(/Simulação Logística Automática/i)).toBeVisible();

    // Alterna para Modelo Indústria com campos vazios para validar exibição discriminada dos motivos de erro
    await page.getByRole('button', { name: /Modelo: Indústria \/ Atacado \(Paletizado\)/i }).click();
    await expect(
      page.getByText(/Fluxo Logístico Modelo Indústria \/ Atacado \(Carga Paletizada em CD\)/i)
    ).toBeVisible();
    await page.getByRole('button', { name: /Simular Publicação no Ambiente Modelo/i }).click();
    await expect(
      page.getByText(/Foram encontradas .* pendência\(s\) na validação do lote/i)
    ).toBeVisible();
    await expect(
      page.getByText(/Informe o nome completo e volume do lote \(mínimo 3 caracteres\)/i)
    ).toBeVisible();

    // Seleciona Modelo Pequeno Mercado válido e conclui publicação simulada
    await page.getByRole('button', { name: /Modelo: Pequeno Mercado \(Estoque Parado\)/i }).click();
    await page.getByRole('button', { name: /Simular Publicação no Ambiente Modelo/i }).click();
    await expect(page.getByText(/SIMULAÇÃO — AMBIENTE MODELO:/i).first()).toBeVisible();
  });

  test('Home e Painel exibem junção de classificações, 2 modos do vendedor e tabela de preços de anúncios', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Usuários Separados por Classificação & Principais Ações/i })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /Comprar & Dar Pequenos Lances/i }).first()).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Anunciantes de Produtos & Serviços Parceiros/i })
    ).toBeVisible();

    await page.goto('/painel/fornecedor');
    await expect(page.getByText(/Modo 1 • Apoio ao Pequeno Comércio & MEI/i).first()).toBeVisible();
    await expect(page.getByText(/Modo 2 • Anunciante Pago/i).first()).toBeVisible();
    await expect(page.getByText(/Tabela de Preços Vigente/i)).toBeVisible();
    await expect(page.getByText(/Anúncio Serviço B2B — 30 Dias/i).first()).toBeVisible();

    await page.goto('/painel/admin?env=modelo');
    await expect(
      page.getByRole('heading', {
        name: /Tabela de Preços & Controle de Anúncios Pagos \(Produtos e Serviços\)/i,
      })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Anunciante Pago \(/i })).toBeVisible();

    await page.goto('/login?tab=anunciante');
    await expect(
      page.getByRole('heading', { name: /Acesso do Anunciante • Produtos & Serviços/i })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anunciante', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Entrar como Anunciante Pago/i })).toBeVisible();
  });

  test('Cadastro limpa formulário e rascunhos ao concluir e saída restaura site limpo com conteúdos públicos', async ({
    page,
  }) => {
    await page.route('**/api/auth/cadastro', async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          requiresEmailConfirmation: true,
          redirectTo: '/painel/comprador?env=original&welcome=1',
        }),
      });
    });

    await page.goto('/cadastro');
    await page.getByRole('button', { name: /Pessoa Física \(CPF\)/i }).first().click();
    await page.getByPlaceholder('000.000.000-00').fill('52998224725');
    await page.getByPlaceholder('Seu nome completo').fill('Maria Helena Varejo');
    await page.getByPlaceholder('contato@suaempresa.com.br').fill('maria.helena@mercado.com.br');
    await page.getByPlaceholder('(11) 99999-0000').fill('11977776666');
    await page.getByPlaceholder('Ex: Varejista#2026').fill('Varejista#2026');
    await page.getByPlaceholder('Repita a senha forte').fill('Varejista#2026');
    await page.locator('input[type="checkbox"]').check();

    await page.getByRole('button', { name: /Criar Minha Conta Oficial no Ambiente Original/i }).click();
    await expect(page.getByRole('heading', { name: /Conta Oficial Criada com Sucesso!/i })).toBeVisible();

    // Confirma que os inputs foram imediatamente limpos (voltando ao padrão limpo) e o rascunho removido do storage
    await expect(page.getByPlaceholder('contato@suaempresa.com.br')).toHaveValue('');
    await expect(page.getByPlaceholder('00.000.000/0001-00')).toHaveValue('');
    const draftAfterSubmit = await page.evaluate(() =>
      window.localStorage.getItem('varejista_cadastro_draft_v1')
    );
    expect(draftAfterSubmit).toBeNull();

    // Ao retornar para /cadastro a página carrega limpa sem dados anteriores
    await page.goto('/cadastro');
    await expect(page.getByPlaceholder('contato@suaempresa.com.br')).toHaveValue('');
    await page.getByRole('button', { name: /Pessoa Física \(CPF\)/i }).first().click();
    await expect(page.getByPlaceholder('Seu nome completo')).toHaveValue('');
    await expect(page.getByPlaceholder('000.000.000-00')).toHaveValue('');

    // Ao encerrar sessão / limpar estado do usuário, a Home volta limpa com os conteúdos públicos
    await page.goto('/');
    await expect(page.getByText(/Carregando pregões/i)).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Ver todos os \d+ pregões/i })).toBeVisible();
    await page.evaluate(() => {
      window.sessionStorage.setItem('varejista_online_env_mode_v1', 'original');
      window.localStorage.setItem('varejista_b2b_cart_v1', '[{"quantidade":1}]');
      window.dispatchEvent(new Event('varejista-session-cleared'));
    });
    await expect
      .poll(() =>
        page.evaluate(() => ({
          env: window.sessionStorage.getItem('varejista_online_env_mode_v1'),
          cart: window.localStorage.getItem('varejista_b2b_cart_v1'),
        }))
      )
      .toEqual({ env: null, cart: null });

    await expect(
      page.getByRole('heading', { name: /Leilões ao Vivo Terminando Hoje/i })
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Usuários Separados por Classificação & Principais Ações/i })
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Anunciantes de Produtos & Serviços Parceiros/i })
    ).toBeVisible();
  });
});
