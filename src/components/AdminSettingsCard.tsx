'use client';

import React, { useState, useEffect, useCallback } from 'react';
import type { SystemSetting } from '@/lib/types';

const SETTING_LABELS: Record<string, string> = {
  anti_sniping_janela_minutos: 'Janela Anti-Sniping (min)',
  escrow_prazo_liberacao_horas: 'Prazo Conferência FOB / Escrow (h)',
  taxa_escrow_bancaria_fixa: 'Tarifa Fixa Custódia PIX SPI (R$)',
  validade_minima_lote_dias: 'Validade Mínima p/ Publicação (dias)',
  exigir_kyc_aprovado_para_lance: 'Exigir KYC Aprovado p/ Lance',
  retirada_fob_janela_padrao_horas: 'Janela Retirada FOB Padrão (h)',
  plataforma_status_operacional: 'Status Operacional do Pregão',
};

export function AdminSettingsCard() {
  const [settings, setSettings] = useState<SystemSetting[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [source, setSource] = useState<string>('loading');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/configuracoes', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.settings)) {
        const list: SystemSetting[] = data.settings;
        setSettings(list);
        setSource(String(data.source || 'database'));
        const nextDrafts: Record<string, string> = {};
        for (const s of list) nextDrafts[s.chave] = s.valor;
        setDraftValues(nextDrafts);
      }
    } catch {
      // mantém estado atual em erro transitório
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const payload = settings.map((s) => ({
        chave: s.chave,
        valor: draftValues[s.chave] ?? s.valor,
      }));
      const res = await fetch('/api/admin/configuracoes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: payload }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setNotice(data?.message || 'Parâmetros salvos com sucesso no Supabase.');
        setSource('database');
        await loadSettings();
      } else {
        setNotice(data?.error || 'Não foi possível salvar os parâmetros globais.');
      }
    } catch {
      setNotice('Erro de comunicação ao gravar parâmetros globais.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-surface-container pb-3">
        <div>
          <h3 className="font-extrabold text-base text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[20px]">settings_applications</span>
            Parâmetros Globais da Plataforma (`system_settings`)
          </h3>
          <p className="text-xs text-on-surface-variant">
            Regras operacionais de anti-sniping, janela FOB, tarifa bancária SPI e conformidade KYC persistidas no Supabase.
          </p>
        </div>
        <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded bg-surface-container text-primary self-start sm:self-auto">
          Origem: {source === 'database' ? 'Supabase DB' : source === 'default' ? 'Padrão Inicial' : 'Verificando'}
        </span>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-secondary-container/30 border border-secondary text-secondary font-bold flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline text-[11px]">
            Fechar
          </button>
        </div>
      )}

      {loading ? (
        <p className="text-on-surface-variant py-4 text-center">
          Carregando parâmetros operacionais...
        </p>
      ) : (
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {settings.map((item) => {
              const label = SETTING_LABELS[item.chave] || item.chave;
              const val = draftValues[item.chave] ?? item.valor;
              return (
                <div
                  key={item.chave}
                  className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-1.5"
                >
                  <label className="block font-bold text-on-surface text-xs">{label}</label>
                  <p className="text-[11px] text-on-surface-variant leading-snug">{item.descricao}</p>

                  {item.tipo === 'boolean' ? (
                    <select
                      value={val}
                      onChange={(e) =>
                        setDraftValues((prev) => ({ ...prev, [item.chave]: e.target.value }))
                      }
                      className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs font-bold text-on-surface"
                    >
                      <option value="true">Ativo (Sim)</option>
                      <option value="false">Desativado (Não)</option>
                    </select>
                  ) : item.chave === 'plataforma_status_operacional' ? (
                    <select
                      value={val}
                      onChange={(e) =>
                        setDraftValues((prev) => ({ ...prev, [item.chave]: e.target.value }))
                      }
                      className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs font-bold text-on-surface"
                    >
                      <option value="ativo">Operação Normal (Ativo)</option>
                      <option value="somente_leitura">Somente Leitura / Auditoria</option>
                      <option value="manutencao">Janela de Manutenção</option>
                    </select>
                  ) : (
                    <input
                      type={item.tipo === 'number' ? 'number' : 'text'}
                      step={item.chave === 'taxa_escrow_bancaria_fixa' ? '0.01' : '1'}
                      min={item.tipo === 'number' ? '0' : undefined}
                      value={val}
                      onChange={(e) =>
                        setDraftValues((prev) => ({ ...prev, [item.chave]: e.target.value }))
                      }
                      className="w-full bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs font-mono font-bold text-primary"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 bg-primary hover:bg-primary-container text-white font-bold rounded-xl text-xs shadow-sm disabled:opacity-50"
            >
              {saving ? 'Gravando no Supabase...' : 'Salvar Parâmetros Globais'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
