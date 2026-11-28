import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, Hammer, Play, Search, X } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';

export const TUTORIAL_STORAGE_KEY = 'city_tycoon_tutorial_dismissed_v1';

interface TutorialStep {
  title: string;
  body: string;
  hint: string;
  icon: 'camera' | 'time' | 'build' | 'inspect';
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    title: 'Navegar pela Cidade',
    body: 'Arraste sobre o mapa para mover ou girar a câmera, use a roda do mouse para aproximar e W/A/S/D para explorar o bairro.',
    hint: 'Você pode usar os presets Aéreo, Bairro, Próxima e Contemp. na barra superior.',
    icon: 'camera',
  },
  {
    title: 'Controlar o Ritmo do Tempo',
    body: 'Pause com Espaço ou escolha velocidades de 0.5x a 8x. A velocidade física dos cidadãos continua natural mesmo em dias mais rápidos.',
    hint: 'Use +1d para pular ao amanhecer ou o botão de avanço mensal.',
    icon: 'time',
  },
  {
    title: 'Obras e Construção',
    body: 'Abra "Obras e Construção" na base da tela para construir vias, residências, comércios e serviços públicos.',
    hint: 'Aperte R para girar a fachada para a rua e Ctrl+Z para desfazer no mesmo dia.',
    icon: 'build',
  },
  {
    title: 'Inspecionar Cidadãos e Lotes',
    body: 'Clique em qualquer cidadão caminhando para acompanhar sua rotina, pensamentos e necessidades, ou selecione um terreno para gerenciar finanças.',
    hint: 'Fique atento aos alertas de demandas no rodapé quando faltarem saúde, escolas ou lazer.',
    icon: 'inspect',
  },
];

function loadDismissed(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function persistDismissed(val: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (val) {
      window.localStorage.setItem(TUTORIAL_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(TUTORIAL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in sandboxed/private contexts
  }
}

export const TutorialCoachmark: React.FC = () => {
  const [stepIndex, setStepIndex] = useState(0);
  const [visible, setVisible] = useState(false);

  const zenMode = useGameStore((s) => s.zenMode);
  const activeEvent = useGameStore((s) => s.activeEvent);
  const endGameReport = useGameStore((s) => s.endGameReport);

  useEffect(() => {
    setVisible(!loadDismissed());
  }, []);

  if (!visible || zenMode || activeEvent || endGameReport) return null;

  const step = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;

  const dismiss = (neverShowAgain: boolean) => {
    if (neverShowAgain) {
      persistDismissed(true);
    }
    setVisible(false);
  };

  return (
    <div
      className="fixed bottom-12 left-3 z-20 pointer-events-none"
      role="region"
      aria-label="Guia rápido do prefeito"
    >
      <div className="pointer-events-auto w-[312px] max-w-[calc(100vw-24px)] bg-[#F2F0E8] border border-[#CBC5B5] rounded-lg shadow-xl overflow-hidden text-[#283B49]">
        <div className="px-3 py-2 bg-[#283B49] text-[#F2F0E8] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {step.icon === 'camera' && <Compass className="w-3.5 h-3.5 text-[#D2A97B] shrink-0" />}
            {step.icon === 'time' && <Play className="w-3.5 h-3.5 text-[#D2A97B] shrink-0" />}
            {step.icon === 'build' && <Hammer className="w-3.5 h-3.5 text-[#D2A97B] shrink-0" />}
            {step.icon === 'inspect' && <Search className="w-3.5 h-3.5 text-[#D2A97B] shrink-0" />}
            <span className="font-display font-semibold text-xs truncate">{step.title}</span>
          </div>
          <span className="font-mono-num text-[10px] text-[#CBC5B5] shrink-0">
            Passo {stepIndex + 1} de {TUTORIAL_STEPS.length}
          </span>
        </div>

        <div className="p-3 space-y-2 text-xs">
          <p className="leading-relaxed text-[#283B49]">{step.body}</p>
          <p className="text-[11px] leading-snug text-[#536877] bg-[#E6E2D6] border border-[#CBC5B5] rounded px-2 py-1.5">
            {step.hint}
          </p>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                onClick={() => dismiss(true)}
                className="text-[11px] text-[#536877] hover:text-[#283B49] underline-offset-2 hover:underline"
              >
                Não mostrar mais
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => dismiss(false)}
                title="Fechar guia"
                className="px-2 py-1 rounded text-[11px] text-[#536877] hover:bg-[#E6E2D6] transition-colors"
              >
                Pular
              </button>
              {!isFirst && (
                <button
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-[#E6E2D6] border border-[#CBC5B5] hover:border-[#283B49] text-[11px] font-medium"
                >
                  <ChevronLeft className="w-3 h-3" />
                  <span>Anterior</span>
                </button>
              )}
              <button
                onClick={() => {
                  if (isLast) {
                    dismiss(true);
                  } else {
                    setStepIndex((i) => Math.min(TUTORIAL_STEPS.length - 1, i + 1));
                  }
                }}
                className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded bg-[#496B57] hover:bg-[#3A5645] text-[#F2F0E8] text-[11px] font-semibold"
              >
                <span>{isLast ? 'Concluir' : 'Próximo'}</span>
                {!isLast && <ChevronRight className="w-3 h-3" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
