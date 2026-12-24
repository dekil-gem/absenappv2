import { Delete, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { normalizePinInput, PIN_MAX_LENGTH, PIN_MIN_LENGTH } from '../shared/authCredentials';

interface PinNumpadProps {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  minLength?: number;
  maxLength?: number;
  disabled?: boolean;
  label?: string;
  onSubmit?: () => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export function PinNumpad({
  id = 'auth-pin',
  value,
  onChange,
  minLength = PIN_MIN_LENGTH,
  maxLength = PIN_MAX_LENGTH,
  disabled = false,
  label = 'PIN Login (4–8 digit angka)',
  onSubmit,
}: PinNumpadProps) {
  const [showDigits, setShowDigits] = useState(false);

  const appendDigit = (digit: string) => {
    if (disabled || value.length >= maxLength) return;
    onChange(normalizePinInput(`${value}${digit}`).slice(0, maxLength));
  };

  const handleBackspace = () => {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  };

  const handleClear = () => {
    if (disabled || value.length === 0) return;
    onChange('');
  };

  const dotCount = Math.max(6, value.length);

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label htmlFor={id} className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            {label}
          </label>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {value.length}/{maxLength}
          </span>
        </div>

        <div className="relative">
          <input
            id={id}
            type={showDigits ? 'text' : 'password'}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            disabled={disabled}
            maxLength={maxLength}
            value={value}
            onChange={(e) => onChange(normalizePinInput(e.target.value).slice(0, maxLength))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && onSubmit && value.length >= minLength) {
                e.preventDefault();
                onSubmit();
              }
            }}
            placeholder={`Minimal ${minLength} digit`}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-center text-lg font-mono font-bold tracking-[0.35em] text-slate-900 placeholder:text-sm placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => setShowDigits((prev) => !prev)}
            aria-label={showDigits ? 'Sembunyikan angka PIN' : 'Tampilkan angka PIN'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1"
          >
            {showDigits ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        {/* Visual digit dots */}
        <div className="flex items-center justify-center gap-2 mt-2" aria-hidden="true">
          {Array.from({ length: dotCount }).map((_, idx) => {
            const filled = idx < value.length;
            return (
              <span
                key={idx}
                className={`h-2.5 w-2.5 rounded-full transition-all ${
                  filled
                    ? 'bg-teal-600 scale-110 dark:bg-teal-400'
                    : 'bg-slate-200 dark:bg-slate-700'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Touch-friendly numeric keypad */}
      <div
        className="grid grid-cols-3 gap-2 select-none"
        role="group"
        aria-label="Tombol angka PIN"
      >
        {KEYS.map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled || value.length >= maxLength}
            onClick={() => appendDigit(digit)}
            className="h-11 rounded-xl border border-slate-200 bg-slate-50 text-base font-bold text-slate-800 hover:bg-slate-100 active:scale-[0.97] active:bg-teal-50 active:border-teal-300 transition disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {digit}
          </button>
        ))}

        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={handleClear}
          aria-label="Hapus semua digit PIN"
          className="h-11 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 active:scale-[0.97] transition disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
        >
          Hapus
        </button>

        <button
          type="button"
          disabled={disabled || value.length >= maxLength}
          onClick={() => appendDigit('0')}
          className="h-11 rounded-xl border border-slate-200 bg-slate-50 text-base font-bold text-slate-800 hover:bg-slate-100 active:scale-[0.97] active:bg-teal-50 active:border-teal-300 transition disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          0
        </button>

        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={handleBackspace}
          aria-label="Hapus satu digit terakhir"
          className="h-11 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-100 active:scale-[0.97] transition disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Delete className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
