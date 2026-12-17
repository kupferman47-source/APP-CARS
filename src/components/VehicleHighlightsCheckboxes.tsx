export const QUICK_VEHICLE_HIGHLIGHTS = [
  'Ar-condicionado',
  'Vidros elétricos',
  'Direção hidráulica',
  'Direção elétrica',
  'Documentos pagos',
  'Documentos em dia',
  'Só transferir',
  'Completo',
  'Alarme e travas',
  'Financiamos / Passamos cartão de crédito',
] as const;

function normalizeHighlightKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CANONICAL_BY_KEY = new Map<string, string>(
  QUICK_VEHICLE_HIGHLIGHTS.map((item) => [normalizeHighlightKey(item), item])
);

// Common spelling variants (e.g. "documentos pago", "documentos em dias")
CANONICAL_BY_KEY.set('ar condicionado', 'Ar-condicionado');
CANONICAL_BY_KEY.set('documentos pago', 'Documentos pagos');
CANONICAL_BY_KEY.set('documento pago', 'Documentos pagos');
CANONICAL_BY_KEY.set('documentos em dias', 'Documentos em dia');
CANONICAL_BY_KEY.set('documento em dia', 'Documentos em dia');
CANONICAL_BY_KEY.set('alarme e trava', 'Alarme e travas');
CANONICAL_BY_KEY.set(
  'financiamos e passamos cartao de credito',
  'Financiamos / Passamos cartão de crédito'
);
CANONICAL_BY_KEY.set(
  'financiamos ou passamos cartao de credito',
  'Financiamos / Passamos cartão de crédito'
);

export function splitHighlightsAndExtraText(highlights: string[]): {
  selectedOptions: string[];
  extraText: string;
} {
  const selectedSet = new Set<string>();
  const extraLines: string[] = [];

  for (const raw of highlights) {
    const cleaned = raw.replace(/^[-•*]\s*/, '').trim();
    if (!cleaned) continue;
    const canonical = CANONICAL_BY_KEY.get(normalizeHighlightKey(cleaned));
    if (canonical) {
      selectedSet.add(canonical);
    } else {
      extraLines.push(cleaned);
    }
  }

  return {
    selectedOptions: QUICK_VEHICLE_HIGHLIGHTS.filter((item) => selectedSet.has(item)),
    extraText: extraLines.join('\n'),
  };
}

export function mergeHighlightsAndExtraText(
  selectedOptions: string[],
  extraText: string
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const option of selectedOptions) {
    const key = normalizeHighlightKey(option);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(option);
  }

  for (const rawLine of extraText.split('\n')) {
    const cleaned = rawLine.replace(/^[-•*]\s*/, '').trim();
    if (!cleaned) continue;
    const key = normalizeHighlightKey(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

interface VehicleHighlightsCheckboxesProps {
  selected: string[];
  onChange: (next: string[]) => void;
  compact?: boolean;
}

export function VehicleHighlightsCheckboxes({
  selected,
  onChange,
  compact = false,
}: VehicleHighlightsCheckboxesProps) {
  const selectedSet = new Set(selected);

  const toggleOption = (option: string) => {
    if (selectedSet.has(option)) {
      onChange(selected.filter((item) => item !== option));
    } else {
      const nextSet = new Set([...selected, option]);
      onChange(QUICK_VEHICLE_HIGHLIGHTS.filter((item) => nextSet.has(item)));
    }
  };

  return (
    <div
      className={`grid grid-cols-2 sm:grid-cols-3 ${
        compact ? 'gap-1.5' : 'gap-2'
      }`}
    >
      {QUICK_VEHICLE_HIGHLIGHTS.map((option) => {
        const checked = selectedSet.has(option);
        return (
          <label
            key={option}
            className={`flex items-center gap-2 rounded-lg border transition-colors cursor-pointer select-none ${
              compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
            } ${
              checked
                ? 'bg-blue-950/60 border-blue-700 text-blue-100 font-semibold'
                : 'bg-[#121215] border-zinc-700 text-zinc-300 hover:bg-zinc-900/80 font-medium'
            }`}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => toggleOption(option)}
              className="w-4 h-4 rounded border-zinc-700 text-blue-400 focus:ring-blue-700 shrink-0 cursor-pointer"
            />
            <span className="leading-tight">{option}</span>
          </label>
        );
      })}
    </div>
  );
}
