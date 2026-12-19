import { ArrowRight } from 'lucide-react';

interface PartnerBanksBannerProps {
  onSimulateClick?: () => void;
  compact?: boolean;
}

function LogoBV() {
  return (
    <svg
      viewBox="0 0 156 44"
      className="h-8 w-auto max-w-full"
      role="img"
      aria-label="Banco BV"
    >
      <rect x="4" y="5" width="34" height="34" rx="9" fill="#0B2AF5" />
      <text
        x="21"
        y="29"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="19"
        letterSpacing="-0.8"
      >
        bv
      </text>
      <circle cx="33" cy="11" r="3" fill="#00D4FF" />
      <text
        x="48"
        y="20"
        fill="#64748B"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="10"
        letterSpacing="0.4"
      >
        BANCO
      </text>
      <text
        x="48"
        y="35"
        fill="#0B2AF5"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="18"
        letterSpacing="-0.4"
      >
        BV
      </text>
    </svg>
  );
}

function LogoBradesco() {
  return (
    <svg
      viewBox="0 0 166 44"
      className="h-8 w-auto max-w-full"
      role="img"
      aria-label="Banco Bradesco"
    >
      <rect x="4" y="5" width="34" height="34" rx="8" fill="#CC092F" />
      {/* Bradesco arch + twin stems emblem */}
      <path
        d="M11 26 C11 16, 31 16, 31 26"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M14.5 22 C16.5 19.5, 25.5 19.5, 27.5 22"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="17.2" y="23.5" width="2.8" height="9.5" rx="1.4" fill="#FFFFFF" />
      <rect x="22" y="21.5" width="2.8" height="11.5" rx="1.4" fill="#FFFFFF" />
      <text
        x="46"
        y="28"
        fill="#CC092F"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize="17"
        letterSpacing="-0.5"
      >
        bradesco
      </text>
    </svg>
  );
}

function LogoPan() {
  return (
    <svg
      viewBox="0 0 156 44"
      className="h-8 w-auto max-w-full"
      role="img"
      aria-label="Banco Pan"
    >
      <rect x="4" y="5" width="34" height="34" rx="8" fill="#00A8E8" />
      <path d="M13 31 L21 12 L29 31 H24.5 L21 21.5 L17.5 31 Z" fill="#FFFFFF" />
      <rect x="17.5" y="25" width="7" height="2.6" rx="1" fill="#0A1F44" />
      <text
        x="47"
        y="19"
        fill="#475569"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="9.5"
        letterSpacing="0.5"
      >
        BANCO
      </text>
      <text
        x="47"
        y="35"
        fill="#0095D9"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="19"
        letterSpacing="0.4"
      >
        PAN
      </text>
    </svg>
  );
}

function LogoSantander() {
  return (
    <svg
      viewBox="0 0 168 44"
      className="h-8 w-auto max-w-full"
      role="img"
      aria-label="Banco Santander"
    >
      <rect x="4" y="5" width="34" height="34" rx="8" fill="#EC0000" />
      {/* Santander flame motif */}
      <path
        d="M21 11.5 C23.5 15, 22.8 18.2, 20.8 20.5 C19.3 22.2, 19.6 24.4, 21 25.8 C17.8 24.5, 16.8 21.2, 18.6 18.4 C19.8 16.4, 20.4 14, 21 11.5 Z"
        fill="#FFFFFF"
      />
      <path
        d="M15.6 16.5 C16.6 19.2, 15.6 21.6, 14.3 23.2 C13.2 24.6, 13.7 26.8, 15.5 27.8 C12.5 26.8, 11.6 23.8, 13.1 21.2 C14.1 19.5, 14.9 18, 15.6 16.5 Z"
        fill="#FFFFFF"
        opacity="0.92"
      />
      <path
        d="M26.4 16.5 C27.8 19, 27 21.6, 25.6 23.2 C24.5 24.6, 24.9 26.8, 26.7 27.8 C29.4 26.8, 30.2 23.7, 28.7 21.1 C27.8 19.5, 27.1 18, 26.4 16.5 Z"
        fill="#FFFFFF"
        opacity="0.92"
      />
      <path
        d="M12.5 29.8 C15.8 32.5, 26.2 32.5, 29.5 29.8"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <text
        x="46"
        y="28"
        fill="#EC0000"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize="16.5"
        letterSpacing="-0.4"
      >
        Santander
      </text>
    </svg>
  );
}

function LogoItau() {
  return (
    <svg
      viewBox="0 0 156 44"
      className="h-8 w-auto max-w-full"
      role="img"
      aria-label="Banco Itaú"
    >
      <rect x="4" y="5" width="34" height="34" rx="8" fill="#EC7000" />
      <rect x="7.5" y="8.5" width="27" height="27" rx="5" fill="#003399" />
      <text
        x="21"
        y="27"
        textAnchor="middle"
        fill="#FFD100"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="12.5"
        letterSpacing="-0.4"
      >
        Itaú
      </text>
      <text
        x="47"
        y="19"
        fill="#64748B"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="9.5"
        letterSpacing="0.5"
      >
        BANCO
      </text>
      <text
        x="47"
        y="35"
        fill="#003399"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="18.5"
        letterSpacing="-0.4"
      >
        Itaú
      </text>
    </svg>
  );
}

function LogoOmni() {
  return (
    <svg
      viewBox="0 0 156 44"
      className="h-8 w-auto max-w-full"
      role="img"
      aria-label="Banco Omni"
    >
      <rect x="4" y="5" width="34" height="34" rx="8" fill="#13294B" />
      <circle
        cx="21"
        cy="22"
        r="9.5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.2"
      />
      <path
        d="M21 12.5 A9.5 9.5 0 0 1 30.5 22"
        fill="none"
        stroke="#F97316"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <text
        x="47"
        y="19"
        fill="#64748B"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="9.5"
        letterSpacing="0.5"
      >
        BANCO
      </text>
      <text
        x="47"
        y="35"
        fill="#13294B"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="18"
        letterSpacing="0.5"
      >
        OMNI
      </text>
    </svg>
  );
}

const PARTNER_BANK_ITEMS = [
  { id: 'bv', name: 'Banco BV', render: LogoBV },
  { id: 'bradesco', name: 'Banco Bradesco', render: LogoBradesco },
  { id: 'pan', name: 'Banco Pan', render: LogoPan },
  { id: 'santander', name: 'Banco Santander', render: LogoSantander },
  { id: 'itau', name: 'Banco Itaú', render: LogoItau },
  { id: 'omni', name: 'Banco Omni', render: LogoOmni },
] as const;

export function PartnerBanksBanner({
  onSimulateClick,
  compact = false,
}: PartnerBanksBannerProps) {
  return (
    <div
      className={`${
        compact ? 'pt-5 mt-5' : 'mt-6 lg:mt-8 pt-6 lg:pt-7'
      } border-t border-zinc-800/90 space-y-4`}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-blue-400">
            Financiamento facilitado · Veículos de lojas parceiras e particulares
          </p>
          <p className="font-display text-base sm:text-lg font-bold text-white tracking-tight">
            Financiamos pelos principais bancos do Brasil
          </p>
        </div>

        {onSimulateClick && (
          <button
            type="button"
            onClick={onSimulateClick}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors whitespace-nowrap cursor-pointer"
          >
            Simular financiamento nos 6 bancos
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {PARTNER_BANK_ITEMS.map((bank) => {
          const Logo = bank.render;
          return (
            <div
              key={bank.id}
              title={bank.name}
              className="h-14 sm:h-16 px-3 rounded-lg bg-white border border-zinc-700/60 flex items-center justify-center shadow-xs transition-transform duration-150 hover:-translate-y-0.5"
            >
              <Logo />
            </div>
          );
        })}
      </div>
    </div>
  );
}
