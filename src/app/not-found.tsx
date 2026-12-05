import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center space-y-6">
      <div className="bg-surface-container-lowest p-8 sm:p-10 rounded-2xl border border-outline-variant/30 shadow-sm space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-primary-fixed text-primary flex items-center justify-center mx-auto">
          <span className="material-symbols-outlined text-4xl">search_off</span>
        </div>
        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-surface-container text-on-surface-variant text-[11px] font-bold uppercase tracking-wider">
            Erro 404 • Página não encontrada
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
            Este endereço ou lote não está disponível
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant max-w-md mx-auto leading-relaxed">
            O conteúdo que você tentou acessar pode ter sido movido, encerrado ou o link está incorreto.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className="px-5 py-2.5 bg-primary hover:bg-primary-container text-white text-xs font-bold rounded-xl shadow-sm transition-colors inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">home</span>
            <span>Voltar para a Página Inicial</span>
          </Link>
          <Link
            href="/catalogo"
            className="px-5 py-2.5 bg-surface-container hover:bg-surface-container-high text-on-surface text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">inventory_2</span>
            <span>Explorar Catálogo B2B</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
