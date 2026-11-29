import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient, isSupabaseServerConfigured } from '@/lib/supabase/server';
import { mapDbCategoryToProductCategory, mapDbSubcategory } from '@/lib/supabase/mappers';
import { DEMO_CATEGORIES, getDemoLots } from '@/lib/demo-data';
import type { ProductSubcategory } from '@/lib/types';

const DEFAULT_SUBCATEGORIES_BY_SLUG: Record<string, Array<{ nome: string; slug: string; icone: string }>> = {
  'alimentos-secos': [
    { nome: 'Cafés & Achocolatados', slug: 'cafes-achocolatados', icone: 'coffee' },
    { nome: 'Massas & Farináceos', slug: 'massas-farinaceos', icone: 'bakery_dining' },
  ],
  'laticinios-frios': [
    { nome: 'Leite UHT & Longa Vida', slug: 'leite-uht', icone: 'egg_alt' },
    { nome: 'Queijos & Embutidos Refrigerados', slug: 'queijos-embutidos', icone: 'kitchen' },
  ],
  'bebidas-sucos': [
    { nome: 'Refrigerantes & Águas', slug: 'refrigerantes-aguas', icone: 'local_drink' },
    { nome: 'Sucos & Néctares', slug: 'sucos-nectares', icone: 'local_bar' },
  ],
  'mercearia-basica': [
    { nome: 'Óleos & Azeites', slug: 'oleos-azeites', icone: 'oil_barrel' },
    { nome: 'Açúcares & Temperos', slug: 'acucares-temperos', icone: 'restaurant' },
  ],
  'mercearia-doce': [
    { nome: 'Biscoitos & Bolachas', slug: 'biscoitos-bolachas', icone: 'cookie' },
    { nome: 'Chocolates & Bomboniere', slug: 'chocolates-bomboniere', icone: 'cake' },
  ],
  'higiene-limpeza': [
    { nome: 'Limpeza Doméstica & Industrial', slug: 'limpeza-pesada', icone: 'cleaning_services' },
    { nome: 'Papelaria & Descartáveis', slug: 'papelaria-descartaveis', icone: 'layers' },
  ],
  cerealista: [
    { nome: 'Arroz & Feijão em Sacaria', slug: 'arroz-feijao-sacaria', icone: 'grain' },
    { nome: 'Grãos & Milho Beneficiado', slug: 'graos-beneficiados', icone: 'agriculture' },
  ],
  hortifruti: [
    { nome: 'Frutas & Cítricos CEASA', slug: 'frutas-ceasa', icone: 'eco' },
    { nome: 'Legumes & Raízes Lavadas', slug: 'legumes-raizes', icone: 'spa' },
  ],
};

function getDefaultSubcategories(categoryId: string, slug: string): ProductSubcategory[] {
  const list = DEFAULT_SUBCATEGORIES_BY_SLUG[slug] || [];
  return list.map((item) => ({
    id: `sub-${slug}-${item.slug}`,
    categoryId,
    nome: item.nome,
    slug: item.slug,
    icone: item.icone,
  }));
}

function countDemoCategories() {
  const demoLots = getDemoLots();
  const slugCount = new Map<string, number>();
  for (const lot of demoLots) {
    const key = lot.produto.categoriaId;
    slugCount.set(key, (slugCount.get(key) || 0) + 1);
  }
  return DEMO_CATEGORIES.map((cat) => ({
    ...cat,
    totalLotes: slugCount.get(cat.slug) ?? slugCount.get(cat.id) ?? cat.totalLotes,
    subcategorias: getDefaultSubcategories(cat.id, cat.slug),
    isDemo: true,
  }));
}

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const envParam = searchParams.get('env');
  const envMode: 'modelo' | 'original' = envParam === 'original' ? 'original' : 'modelo';
  if (!isSupabaseServerConfigured) {
    return NextResponse.json({
      categories:
        envMode === 'modelo'
          ? countDemoCategories()
          : DEMO_CATEGORIES.map((c) => ({
              ...c,
              totalLotes: 0,
              subcategorias: getDefaultSubcategories(c.id, c.slug),
              isDemo: false,
            })),
    });
  }

  try {
    const supabase = createServerSupabaseClient();
    const [{ data: categoriesRows, error }, { data: subcategoriesRows }, { data: auctionsRows }] =
      await Promise.all([
        supabase.from('categories').select('*').eq('ativo', true).order('nome', { ascending: true }),
        supabase.from('subcategories').select('*').eq('ativo', true).order('nome', { ascending: true }),
        supabase
          .from('auctions')
          .select('id, status, is_demo, products(categoria_id, is_demo)')
          .in('status', ['ativo', 'reta_final']),
      ]);

    if (error) {
      if (error.code === 'PGRST205' || error.code === '42703') {
        return NextResponse.json({
          categories:
            envMode === 'modelo'
              ? countDemoCategories()
              : DEMO_CATEGORIES.map((c) => ({
                  ...c,
                  totalLotes: 0,
                  subcategorias: getDefaultSubcategories(c.id, c.slug),
                  isDemo: false,
                })),
        });
      }
      return NextResponse.json({ error: error.message, categories: [] }, { status: 500 });
    }

    const subMap = new Map<string, ProductSubcategory[]>();
    for (const sRow of subcategoriesRows || []) {
      const mapped = mapDbSubcategory(sRow as Record<string, unknown>);
      if (!subMap.has(mapped.categoryId)) {
        subMap.set(mapped.categoryId, []);
      }
      subMap.get(mapped.categoryId)!.push(mapped);
    }

    const counts = new Map<string, number>();
    for (const a of auctionsRows || []) {
      const prod = (a.products || {}) as { categoria_id?: string; is_demo?: boolean };
      const rowIsDemo = Boolean((a as { is_demo?: boolean }).is_demo || prod.is_demo);
      if (envMode === 'original' && rowIsDemo) continue;
      if (envMode === 'modelo' && !rowIsDemo) continue;
      if (prod.categoria_id) {
        counts.set(prod.categoria_id, (counts.get(prod.categoria_id) || 0) + 1);
      }
    }

    if (!categoriesRows || categoriesRows.length === 0) {
      return NextResponse.json({
        categories:
          envMode === 'modelo'
            ? countDemoCategories()
            : DEMO_CATEGORIES.map((c) => ({
                ...c,
                totalLotes: 0,
                subcategorias: getDefaultSubcategories(c.id, c.slug),
                isDemo: false,
              })),
        env: envMode,
      });
    }

    const categories = (categoriesRows || []).map((row) => {
      const catId = String(row.id);
      const catSlug = String(row.slug || '');
      const subs = subMap.get(catId);
      const resolvedSubs = subs && subs.length > 0 ? subs : getDefaultSubcategories(catId, catSlug);
      const cat = mapDbCategoryToProductCategory(
        row as Record<string, unknown>,
        counts.get(catId) || 0,
        resolvedSubs
      );
      if (envMode === 'modelo' && cat.totalLotes === 0) {
        const demoFallback = countDemoCategories().find((d) => d.slug === cat.slug);
        return {
          ...cat,
          totalLotes: demoFallback?.totalLotes ?? 0,
          isDemo: true,
        };
      }
      return {
        ...cat,
        isDemo: envMode === 'modelo',
      };
    });

    if (envMode === 'modelo' && categories.every((c) => c.totalLotes === 0)) {
      return NextResponse.json({ categories: countDemoCategories() });
    }

    return NextResponse.json({ categories, env: envMode });
  } catch (err) {
    console.error('Erro ao buscar categorias:', err);
    return NextResponse.json({
      categories:
        envMode === 'modelo'
          ? countDemoCategories()
          : DEMO_CATEGORIES.map((c) => ({
              ...c,
              totalLotes: 0,
              subcategorias: getDefaultSubcategories(c.id, c.slug),
              isDemo: false,
            })),
    });
  }
}
