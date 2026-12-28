'use client';

import React from 'react';
import { validateStrongPassword, type PasswordPolicyContext } from '@/lib/password-policy';

interface PasswordStrengthMeterProps {
  password: string;
  context?: PasswordPolicyContext;
}

export function PasswordStrengthMeter({ password, context }: PasswordStrengthMeterProps) {
  const result = validateStrongPassword(password, context);

  const barColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: 'bg-outline-variant/40 w-0',
    1: 'bg-error w-1/4',
    2: 'bg-amber-500 w-2/4',
    3: 'bg-secondary w-3/4',
    4: 'bg-emerald-600 w-full',
  };

  const labelColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: 'text-on-surface-variant',
    1: 'text-error',
    2: 'text-amber-700',
    3: 'text-secondary',
    4: 'text-emerald-700',
  };

  const requirements = [
    { ok: result.checks.minLength, label: 'Mínimo 8 caracteres' },
    { ok: result.checks.hasUpper, label: '1 letra maiúscula (A-Z)' },
    { ok: result.checks.hasLower, label: '1 letra minúscula (a-z)' },
    { ok: result.checks.hasDigit, label: '1 número (0-9)' },
    { ok: result.checks.hasSpecial, label: '1 símbolo (!@#$%...)' },
    { ok: result.checks.noSpaces, label: 'Sem espaços' },
  ];

  return (
    <div className="mt-2 space-y-2 rounded-xl bg-surface-container-low/80 border border-outline-variant/30 p-3">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-bold text-on-surface-variant uppercase tracking-wide">
          Força da Senha:
        </span>
        <span className={`font-extrabold ${labelColors[result.score]}`}>
          {password ? result.label : 'Aguardando digitação'}
        </span>
      </div>

      <div className="h-1.5 w-full rounded-full bg-surface-container overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-300 ${barColors[result.score]}`} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-0.5">
        {requirements.map((req) => (
          <div
            key={req.label}
            className={`flex items-center gap-1 text-[11px] font-semibold ${
              password && req.ok
                ? 'text-secondary'
                : password && !req.ok
                ? 'text-on-surface-variant'
                : 'text-on-surface-variant/80'
            }`}
          >
            <span className="material-symbols-outlined text-[14px]">
              {password && req.ok ? 'check_circle' : 'radio_button_unchecked'}
            </span>
            <span>{req.label}</span>
          </div>
        ))}
      </div>

      {password && (!result.checks.notCommonOrSequential || !result.checks.noPersonalData) && (
        <p className="text-[11px] font-bold text-error flex items-center gap-1 pt-0.5">
          <span className="material-symbols-outlined text-[14px]">warning</span>
          <span>{result.error}</span>
        </p>
      )}
    </div>
  );
}
