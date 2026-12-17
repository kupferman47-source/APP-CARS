import { Calculator, Car, LayoutDashboard, PlusCircle } from 'lucide-react';
import type { AppSection } from '../types';

interface HeaderProps {
  brandName: string;
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
}

const NAV_ITEMS: { id: AppSection; label: string; mobileLabel: string }[] = [
  { id: 'vitrine', label: 'Vitrine', mobileLabel: 'Vitrine' },
  { id: 'vender', label: 'Vender Veículo', mobileLabel: 'Anunciar' },
  { id: 'financiamento', label: 'Simular Crédito', mobileLabel: 'Simular' },
  { id: 'painel', label: 'Painel', mobileLabel: 'Painel' },
];

export function VerifiedSeal({ className = 'w-4 h-4 sm:w-[18px] sm:h-[18px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      role="img"
      aria-label="Perfil verificado"
      className={`${className} shrink-0`}
      fill="none"
    >
      <path
        d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"
        fill="#1D9BF0"
      />
      <path
        d="m9 12 2 2 4-4"
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Header({ brandName, activeSection, onNavigate }: HeaderProps) {
  const handleNavClick = (section: AppSection) => {
    onNavigate(section);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const primaryActionTarget: AppSection = activeSection === 'painel' ? 'vitrine' : 'vender';
  const primaryActionLabel = activeSection === 'painel' ? 'Ver vitrine' : 'Anunciar grátis';

  const renderMobileIcon = (id: AppSection, isActive: boolean) => {
    const cls = `w-5 h-5 ${isActive ? 'text-blue-400' : 'text-zinc-400'}`;
    if (id === 'vitrine') return <Car className={cls} />;
    if (id === 'vender') return <PlusCircle className={cls} />;
    if (id === 'financiamento') return <Calculator className={cls} />;
    return <LayoutDashboard className={cls} />;
  };

  return (
    <>
      {/* Top Bar: Static on mobile (so bottom tab bar stays well under 15% sticky cap), sticky on tablet/desktop */}
      <header className="relative md:sticky md:top-0 z-40 bg-[#09090B]/95 backdrop-blur-sm border-b border-zinc-800">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-4 lg:gap-8">
          {/* Zone 1: Single-line brand wordmark with verified seal & safe mobile truncation */}
          <button
            type="button"
            onClick={() => handleNavClick('vitrine')}
            title={`${brandName} · Verificado`}
            className="inline-flex items-center gap-1.5 font-display text-[15px] sm:text-base lg:text-lg font-bold tracking-tight text-white min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm cursor-pointer text-left"
          >
            <span className="whitespace-nowrap truncate">{brandName}</span>
            <VerifiedSeal />
          </button>

          {/* Zone 2: 4 concise single-line navigation links (Tablet md & Desktop lg+) */}
          <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-4 lg:gap-7">
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`relative py-1 text-xs lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm ${
                    isActive
                      ? 'text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 -bottom-[21px] h-0.5 bg-blue-500"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => handleNavClick(primaryActionTarget)}
              className="inline-flex items-center justify-center px-3 sm:px-4 py-2 min-h-[40px] text-xs lg:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090B] focus-visible:ring-blue-500"
            >
              {primaryActionLabel}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (< md only) */}
      <nav
        aria-label="Navegação mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0D0D10]/95 backdrop-blur-md border-t border-zinc-800 pb-safe shadow-[0_-4px_16px_rgba(0,0,0,0.45)]"
      >
        <div className="grid grid-cols-4 h-16 max-w-lg mx-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-colors cursor-pointer ${
                  isActive ? 'text-blue-400' : 'text-zinc-400 active:text-white'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-4 right-4 h-0.5 bg-blue-500 rounded-b-full"
                  />
                )}
                {renderMobileIcon(item.id, isActive)}
                <span className={`text-[11px] leading-tight whitespace-nowrap ${isActive ? 'font-bold' : 'font-medium'}`}>
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
