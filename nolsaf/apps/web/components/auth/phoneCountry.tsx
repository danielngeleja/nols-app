"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

/**
 * Shared phone entry for sign-in, sign-up, password reset and onboarding:
 * a country code picker plus per-country national digit rules. Keep these
 * rules in step with PHONE_RULES in apps/api/src/routes/auth.ts.
 */

export const COUNTRY_CODES = [
  // East Africa — primary markets
  { code: '+255', country: 'TZ', flag: '🇹🇿', label: 'Tanzania' },
  { code: '+254', country: 'KE', flag: '🇰🇪', label: 'Kenya' },
  { code: '+256', country: 'UG', flag: '🇺🇬', label: 'Uganda' },
  { code: '+250', country: 'RW', flag: '🇷🇼', label: 'Rwanda' },
  // East & Central Africa — expansion
  { code: '+251', country: 'ET', flag: '🇪🇹', label: 'Ethiopia' },
  { code: '+257', country: 'BI', flag: '🇧🇮', label: 'Burundi' },
  { code: '+243', country: 'CD', flag: '🇨🇩', label: 'DR Congo' },
  { code: '+252', country: 'SO', flag: '🇸🇴', label: 'Somalia' },
  { code: '+211', country: 'SS', flag: '🇸🇸', label: 'South Sudan' },
  // Southern Africa
  { code: '+265', country: 'MW', flag: '🇲🇼', label: 'Malawi' },
  { code: '+258', country: 'MZ', flag: '🇲🇿', label: 'Mozambique' },
  { code: '+260', country: 'ZM', flag: '🇿🇲', label: 'Zambia' },
  { code: '+263', country: 'ZW', flag: '🇿🇼', label: 'Zimbabwe' },
  { code: '+27',  country: 'ZA', flag: '🇿🇦', label: 'South Africa' },
  // Indian Ocean & safari circuit
  { code: '+269', country: 'KM', flag: '🇰🇲', label: 'Comoros' },
  { code: '+248', country: 'SC', flag: '🇸🇨', label: 'Seychelles' },
  { code: '+230', country: 'MU', flag: '🇲🇺', label: 'Mauritius' },
  { code: '+267', country: 'BW', flag: '🇧🇼', label: 'Botswana' },
  { code: '+264', country: 'NA', flag: '🇳🇦', label: 'Namibia' },
  { code: '+244', country: 'AO', flag: '🇦🇴', label: 'Angola' },
  // West & North Africa
  { code: '+234', country: 'NG', flag: '🇳🇬', label: 'Nigeria' },
  { code: '+233', country: 'GH', flag: '🇬🇭', label: 'Ghana' },
  { code: '+221', country: 'SN', flag: '🇸🇳', label: 'Senegal' },
  { code: '+237', country: 'CM', flag: '🇨🇲', label: 'Cameroon' },
  { code: '+225', country: 'CI', flag: '🇨🇮', label: "Côte d'Ivoire" },
  { code: '+249', country: 'SD', flag: '🇸🇩', label: 'Sudan' },
  { code: '+212', country: 'MA', flag: '🇲🇦', label: 'Morocco' },
  { code: '+213', country: 'DZ', flag: '🇩🇿', label: 'Algeria' },
  { code: '+216', country: 'TN', flag: '🇹🇳', label: 'Tunisia' },
  { code: '+20',  country: 'EG', flag: '🇪🇬', label: 'Egypt' },
  // Europe — top tourism sources for East Africa
  { code: '+44',  country: 'GB', flag: '🇬🇧', label: 'United Kingdom' },
  { code: '+49',  country: 'DE', flag: '🇩🇪', label: 'Germany' },
  { code: '+33',  country: 'FR', flag: '🇫🇷', label: 'France' },
  { code: '+39',  country: 'IT', flag: '🇮🇹', label: 'Italy' },
  { code: '+31',  country: 'NL', flag: '🇳🇱', label: 'Netherlands' },
  { code: '+34',  country: 'ES', flag: '🇪🇸', label: 'Spain' },
  { code: '+351', country: 'PT', flag: '🇵🇹', label: 'Portugal' },
  { code: '+32',  country: 'BE', flag: '🇧🇪', label: 'Belgium' },
  { code: '+41',  country: 'CH', flag: '🇨🇭', label: 'Switzerland' },
  { code: '+43',  country: 'AT', flag: '🇦🇹', label: 'Austria' },
  { code: '+48',  country: 'PL', flag: '🇵🇱', label: 'Poland' },
  { code: '+420', country: 'CZ', flag: '🇨🇿', label: 'Czechia' },
  { code: '+353', country: 'IE', flag: '🇮🇪', label: 'Ireland' },
  { code: '+46',  country: 'SE', flag: '🇸🇪', label: 'Sweden' },
  { code: '+47',  country: 'NO', flag: '🇳🇴', label: 'Norway' },
  { code: '+45',  country: 'DK', flag: '🇩🇰', label: 'Denmark' },
  { code: '+7',   country: 'RU', flag: '🇷🇺', label: 'Russia' },
  { code: '+380', country: 'UA', flag: '🇺🇦', label: 'Ukraine' },
  { code: '+90',  country: 'TR', flag: '🇹🇷', label: 'Turkey' },
  // Middle East
  { code: '+971', country: 'AE', flag: '🇦🇪', label: 'UAE' },
  { code: '+972', country: 'IL', flag: '🇮🇱', label: 'Israel' },
  { code: '+966', country: 'SA', flag: '🇸🇦', label: 'Saudi Arabia' },
  { code: '+974', country: 'QA', flag: '🇶🇦', label: 'Qatar' },
  { code: '+968', country: 'OM', flag: '🇴🇲', label: 'Oman' },
  { code: '+965', country: 'KW', flag: '🇰🇼', label: 'Kuwait' },
  // Asia-Pacific
  { code: '+91',  country: 'IN', flag: '🇮🇳', label: 'India' },
  { code: '+86',  country: 'CN', flag: '🇨🇳', label: 'China' },
  { code: '+81',  country: 'JP', flag: '🇯🇵', label: 'Japan' },
  { code: '+82',  country: 'KR', flag: '🇰🇷', label: 'South Korea' },
  { code: '+65',  country: 'SG', flag: '🇸🇬', label: 'Singapore' },
  { code: '+60',  country: 'MY', flag: '🇲🇾', label: 'Malaysia' },
  { code: '+62',  country: 'ID', flag: '🇮🇩', label: 'Indonesia' },
  { code: '+66',  country: 'TH', flag: '🇹🇭', label: 'Thailand' },
  { code: '+63',  country: 'PH', flag: '🇵🇭', label: 'Philippines' },
  { code: '+92',  country: 'PK', flag: '🇵🇰', label: 'Pakistan' },
  { code: '+61',  country: 'AU', flag: '🇦🇺', label: 'Australia' },
  { code: '+64',  country: 'NZ', flag: '🇳🇿', label: 'New Zealand' },
  // Americas
  { code: '+1',   country: 'US', flag: '🇺🇸', label: 'United States / Canada' },
  { code: '+52',  country: 'MX', flag: '🇲🇽', label: 'Mexico' },
  { code: '+55',  country: 'BR', flag: '🇧🇷', label: 'Brazil' },
  { code: '+54',  country: 'AR', flag: '🇦🇷', label: 'Argentina' },
] as const;

export const PHONE_RULES: Record<string, { min: number; max: number; example: string }> = {
  '+255': { min: 9, max: 9, example: '712345678' },
  '+254': { min: 9, max: 9, example: '712345678' },
  '+256': { min: 9, max: 9, example: '712345678' },
  '+250': { min: 9, max: 9, example: '788123456' },
  '+251': { min: 9, max: 9, example: '911234567' },
  '+257': { min: 8, max: 8, example: '79123456' },
  '+243': { min: 9, max: 9, example: '991234567' },
  '+252': { min: 8, max: 9, example: '612345678' },
  '+211': { min: 9, max: 9, example: '912345678' },
  '+265': { min: 9, max: 9, example: '991234567' },
  '+258': { min: 9, max: 9, example: '841234567' },
  '+260': { min: 9, max: 9, example: '971234567' },
  '+263': { min: 9, max: 9, example: '771234567' },
  '+27': { min: 9, max: 9, example: '821234567' },
  '+234': { min: 10, max: 10, example: '8012345678' },
  '+233': { min: 9, max: 9, example: '241234567' },
  '+212': { min: 9, max: 9, example: '612345678' },
  '+20': { min: 10, max: 10, example: '1012345678' },
  '+269': { min: 7, max: 7, example: '3212345' },
  '+248': { min: 7, max: 7, example: '2510123' },
  '+230': { min: 8, max: 8, example: '52512345' },
  '+267': { min: 8, max: 8, example: '71123456' },
  '+264': { min: 9, max: 9, example: '811234567' },
  '+244': { min: 9, max: 9, example: '923123456' },
  '+221': { min: 9, max: 9, example: '701234567' },
  '+237': { min: 9, max: 9, example: '671234567' },
  '+225': { min: 10, max: 10, example: '0123456789' },
  '+249': { min: 9, max: 9, example: '911231234' },
  '+213': { min: 9, max: 9, example: '551234567' },
  '+216': { min: 8, max: 8, example: '20123456' },
  '+44': { min: 10, max: 10, example: '7400123456' },
  '+49': { min: 10, max: 11, example: '15123456789' },
  '+33': { min: 9, max: 9, example: '612345678' },
  '+39': { min: 9, max: 10, example: '3123456789' },
  '+31': { min: 9, max: 9, example: '612345678' },
  '+34': { min: 9, max: 9, example: '612345678' },
  '+351': { min: 9, max: 9, example: '912345678' },
  '+32': { min: 8, max: 9, example: '470123456' },
  '+41': { min: 9, max: 9, example: '781234567' },
  '+43': { min: 10, max: 11, example: '6641234567' },
  '+48': { min: 9, max: 9, example: '512345678' },
  '+420': { min: 9, max: 9, example: '601123456' },
  '+353': { min: 9, max: 9, example: '851234567' },
  '+46': { min: 9, max: 9, example: '701234567' },
  '+47': { min: 8, max: 8, example: '40612345' },
  '+45': { min: 8, max: 8, example: '20123456' },
  '+7': { min: 10, max: 10, example: '9123456789' },
  '+380': { min: 9, max: 9, example: '501234567' },
  '+90': { min: 10, max: 10, example: '5012345678' },
  '+971': { min: 9, max: 9, example: '501234567' },
  '+972': { min: 9, max: 9, example: '501234567' },
  '+966': { min: 9, max: 9, example: '512345678' },
  '+974': { min: 8, max: 8, example: '33123456' },
  '+968': { min: 8, max: 8, example: '92123456' },
  '+965': { min: 8, max: 8, example: '50012345' },
  '+91': { min: 10, max: 10, example: '9876543210' },
  '+86': { min: 11, max: 11, example: '13800138000' },
  '+81': { min: 10, max: 10, example: '9012345678' },
  '+82': { min: 9, max: 10, example: '1012345678' },
  '+65': { min: 8, max: 8, example: '81234567' },
  '+60': { min: 9, max: 10, example: '123456789' },
  '+62': { min: 9, max: 12, example: '81234567890' },
  '+66': { min: 9, max: 9, example: '812345678' },
  '+63': { min: 10, max: 10, example: '9171234567' },
  '+92': { min: 10, max: 10, example: '3001234567' },
  '+61': { min: 9, max: 9, example: '412345678' },
  '+64': { min: 8, max: 10, example: '211234567' },
  '+1': { min: 10, max: 10, example: '2015550123' },
  '+52': { min: 10, max: 10, example: '5512345678' },
  '+55': { min: 10, max: 11, example: '11912345678' },
  '+54': { min: 10, max: 11, example: '91123456789' },
};

export const getPhoneRule = (code: string) => PHONE_RULES[code] || { min: 6, max: 12, example: '123456789' };
export const getPhonePlaceholder = (code: string) => getPhoneRule(code).example;
export const getCountryLabel = (code: string) => COUNTRY_CODES.find((c) => c.code === code)?.label || 'selected country';
export const getPhoneMaxLength = (code: string) => getPhoneRule(code).max;
/**
 * Most local numbers are written with a trunk "0" (0712 345 678 in Tanzania,
 * 07400 123456 in the UK). People may type it; it is not part of the
 * international number. Countries whose national numbers really start with 0
 * (Côte d'Ivoire, example "0123456789") keep it.
 */
const keepsLeadingZero = (code: string) => getPhoneRule(code).example.startsWith('0');

/** National digits without the trunk "0", ready to put after the country code. */
export const stripTrunkZero = (value: string, code: string) => {
  const digits = String(value || '').replace(/[^0-9]/g, '');
  return keepsLeadingZero(code) ? digits : digits.replace(/^0+/, '');
};

/** Digits only, one optional trunk "0" kept as typed, then the country's maximum. */
export const sanitizePhoneInput = (value: string, code: string) => {
  const digits = String(value || '').replace(/[^0-9]/g, '');
  if (keepsLeadingZero(code)) return digits.slice(0, getPhoneMaxLength(code));
  const trunk = digits.startsWith('0') ? '0' : '';
  return trunk + digits.replace(/^0+/, '').slice(0, getPhoneMaxLength(code));
};

export const isPhoneLengthValid = (value: string, code: string) => {
  const digits = stripTrunkZero(value, code);
  const { min, max } = getPhoneRule(code);
  return digits.length >= min && digits.length <= max;
};
export const getPhoneLengthHint = (code: string) => {
  const { min, max } = getPhoneRule(code);
  return min === max ? `Enter ${min} digits for ${getCountryLabel(code)}` : `Enter ${min}-${max} digits for ${getCountryLabel(code)}`;
};

export function CountryCodePicker({ value, onChange, embedded = false }: { value: string; onChange: (v: string) => void; embedded?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = COUNTRY_CODES.find((c) => c.code === value) ?? COUNTRY_CODES[0];

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, close]);

  return (
    <div ref={ref} className={embedded ? "relative h-full flex-shrink-0" : "relative w-[122px] min-w-[122px] flex-shrink-0"}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Country code ${selected.code}`}
        className={embedded
          ? "flex h-full items-center gap-1.5 rounded-l-xl border-0 bg-transparent pl-3.5 pr-2.5 text-[14.5px] font-semibold text-slate-800 transition hover:bg-slate-50 focus:outline-none"
          : "box-border flex h-11 w-full items-center justify-between gap-1.5 rounded-lg border border-solid border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 [font-family:inherit] transition-colors hover:border-slate-400 focus:outline-none focus:border-[#02665e] focus:shadow-[0_0_0_4px_rgba(2,102,94,0.12)]"}
      >
        <span className="text-base leading-none">{selected.flag}</span>
        <span>{selected.code}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1.5 z-50 min-w-[150px] overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-lg">
          <div className="max-h-[260px] overflow-y-auto overscroll-contain">
            {COUNTRY_CODES.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => { onChange(c.code); close(); }}
                className={`w-full flex items-center gap-2.5 border-0 px-3.5 py-2 text-sm transition-colors whitespace-nowrap ${
                  c.code === value
                    ? 'bg-[#02665e]/10 text-[#02665e] font-semibold'
                    : 'bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="text-base leading-none">{c.flag}</span>
                <span className="font-medium">{c.code}</span>
                {c.code === value && <Check className="w-3.5 h-3.5 text-[#02665e] flex-shrink-0" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Split a stored phone ("+255712345678", "0712345678", "255712345678") into
 * the picker's country code and the national digits, the same way the API
 * normalizes it (default country +255).
 */
export function splitPhoneByCountry(full: string, fallback = '+255'): { code: string; national: string } {
  let clean = String(full || '').trim().replace(/[^\d+]/g, '');
  if (clean.startsWith('00')) clean = `+${clean.slice(2)}`;
  if (clean.startsWith('+')) {
    const match = [...COUNTRY_CODES]
      .map((c) => c.code as string)
      .sort((a, b) => b.length - a.length)
      .find((code) => clean.startsWith(code));
    if (match) return { code: match, national: clean.slice(match.length).replace(/\D/g, '') };
    return { code: fallback, national: clean.replace(/\D/g, '') };
  }
  const fallbackDigits = fallback.replace(/\D/g, '');
  if (clean.startsWith(fallbackDigits)) return { code: fallback, national: clean.slice(fallbackDigits.length) };
  if (clean.startsWith('0')) return { code: fallback, national: clean.slice(1) };
  return { code: fallback, national: clean };
}

/**
 * Full international number for sending or storage ("0712345678" with +255
 * becomes "+255712345678"), or '' when no digits were entered.
 */
export const joinPhoneByCountry = (code: string, national: string) => {
  const digits = stripTrunkZero(national, code);
  return digits ? `${code}${digits}` : '';
};
