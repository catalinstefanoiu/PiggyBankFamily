/**
 * chart.component.ts — graficele aplicației (bibliotecă: Chart.js).
 *
 * Conține:
 *  - ChartComponent (<app-chart [config]="...">): desenează un grafic pe un <canvas>
 *    și îl redesenează automat când datele se schimbă;
 *  - funcții care construiesc configurații gata făcute: bare grupate, bare orizontale, linii.
 * Toate au același stil: linii subțiri, grilă discretă, sume afișate în lei.
 */
import { Component, ElementRef, OnDestroy, effect, input, viewChild } from '@angular/core';
import { Chart, registerables, type ChartConfiguration } from 'chart.js';
import { lei } from '../core/format';

// Activăm toate tipurile de grafice din Chart.js și setăm un stil comun (font, culori, tooltip).
Chart.register(...registerables);
Chart.defaults.font.family = 'Roboto, system-ui, "Segoe UI", sans-serif';
Chart.defaults.font.size = 12;
Chart.defaults.color = '#666666';
Chart.defaults.borderColor = '#e7e7e7';
Chart.defaults.plugins.tooltip.backgroundColor = '#191919';
Chart.defaults.plugins.tooltip.padding = 10;
Chart.defaults.plugins.tooltip.cornerRadius = 8;
Chart.defaults.plugins.legend.labels.usePointStyle = true;
Chart.defaults.plugins.legend.labels.boxWidth = 8;

/** Învelitoare Angular pentru Chart.js: redesenează graficul când se schimbă configurația. */
@Component({
  selector: 'app-chart',
  template: `<div class="chart-box" [style.height.px]="height()"><canvas #canvas [attr.aria-label]="label()" role="img"></canvas></div>`,
  styles: `.chart-box { position: relative; width: 100%; }`,
})
export class ChartComponent implements OnDestroy {
  // input() = valori primite de la pagina-părinte, ex. <app-chart [config]="cfg" [height]="300">
  readonly config = input.required<ChartConfiguration>();
  readonly height = input(260);
  readonly label = input('Grafic');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart?: Chart;

  constructor() {
    // effect() rulează din nou ori de câte ori se schimbă config(): ștergem graficul vechi și desenăm altul.
    effect(() => {
      const cfg = this.config();
      const el = this.canvas().nativeElement;
      this.chart?.destroy();
      this.chart = new Chart(el, cfg);
    });
  }

  /** Când componenta dispare de pe ecran, eliberăm memoria ocupată de grafic. */
  ngOnDestroy(): void {
    this.chart?.destroy();
  }
}

// ---------- Configurații reutilizabile (stil comun: linii subțiri, grilă discretă, tooltip în lei) ----------

// Valorile de pe axă și din tooltip se afișează ca sume în lei.
const moneyTicks = { callback: (v: string | number) => lei(Number(v)) };
const moneyTooltip = {
  callbacks: {
    label: (ctx: { dataset: { label?: string }; parsed: { x: number | null; y: number | null }; chart: { options: { indexAxis?: string } } }) => {
      const value = ctx.chart.options.indexAxis === 'y' ? ctx.parsed.x : ctx.parsed.y;
      return `${ctx.dataset.label ? ctx.dataset.label + ': ' : ''}${lei(value ?? 0)}`;
    },
  },
};

/**
 * Când toate valorile sunt 0 (familie nouă, fără date), Chart.js alege axa 0–1 și ar scrie
 * „0 lei, 0 lei, 1 lei...”. În acest caz cerem o axă 0–1.000 lei, cu valori rotunde.
 */
function emptyMax(values: number[]): number | undefined {
  return values.some((v) => v > 0) ? undefined : 1000;
}
// Pe axa verticală, cel mult 6 valori (0, 200, 400... în loc de 11 rânduri înghesuite).
const yMoneyTicks = { ...moneyTicks, maxTicksLimit: 6 };

/** Bare verticale grupate, ex. venituri vs. cheltuieli pe ultimele luni. */
export function groupedBars(labels: string[], series: { label: string; data: number[]; color: string }[]): ChartConfiguration {
  return {
    type: 'bar',
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label,
        data: s.data,
        backgroundColor: s.color,
        borderRadius: 4,
        borderSkipped: 'bottom',
        maxBarThickness: 26,
        categoryPercentage: 0.7,
        barPercentage: 0.9,
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'top', align: 'end' }, tooltip: moneyTooltip as never },
      scales: {
        x: { grid: { display: false }, border: { color: '#c2c2c2' } },
        y: { beginAtZero: true, suggestedMax: emptyMax(series.flatMap((s) => s.data)), ticks: yMoneyTicks, border: { display: false } },
      },
    },
  };
}

/** Bare orizontale, ex. cheltuielile pe categorii (cea mai mare sus). */
export function horizontalBars(labels: string[], data: number[], colors: string | string[], datasetLabel = 'Sumă'): ChartConfiguration {
  return {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: datasetLabel, data, backgroundColor: colors, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 18 }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: moneyTooltip as never },
      scales: {
        x: { beginAtZero: true, suggestedMax: emptyMax(data), ticks: { ...moneyTicks, maxTicksLimit: 5 }, border: { display: false } },
        y: { grid: { display: false }, border: { color: '#c2c2c2' } },
      },
    },
  };
}

/** Grafic cu linii, ex. evoluția economiilor în simulatorul de investiții. */
export function lines(labels: string[], series: { label: string; data: number[]; color: string; fill?: boolean }[]): ChartConfiguration {
  return {
    type: 'line',
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label,
        data: s.data,
        borderColor: s.color,
        backgroundColor: s.color + '22',
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 5,
        fill: s.fill ?? false,
        tension: 0.25,
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'top', align: 'end' }, tooltip: moneyTooltip as never },
      scales: {
        x: { grid: { display: false }, border: { color: '#c2c2c2' }, ticks: { maxTicksLimit: 12 } },
        y: { beginAtZero: true, suggestedMax: emptyMax(series.flatMap((s) => s.data)), ticks: yMoneyTicks, border: { display: false } },
      },
    },
  };
}
