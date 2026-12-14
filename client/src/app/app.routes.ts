/**
 * app.routes.ts — rutele aplicației: ce pagină se afișează pentru fiecare adresă.
 *
 * Exemplu: /tranzactii → TransactionsPage. Paginile din interior stau „în” ShellComponent
 * (meniul și bara de sus) și sunt protejate de authGuard: fără cont, utilizatorul ajunge la /login.
 */
import { Routes } from '@angular/router';
import { authGuard } from './core/auth.service';
import { ShellComponent } from './layout/shell.component';

// Paginile se încarcă la cerere (lazy loading), ca prima încărcare să fie rapidă.
export const routes: Routes = [
  { path: 'login', title: 'Autentificare · Pușculița', loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage) },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard], // „paznicul”: lasă să treacă doar utilizatorii autentificați
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'tablou' },
      { path: 'tablou', title: 'Tablou de bord · Pușculița', loadComponent: () => import('./pages/dashboard.page').then((m) => m.DashboardPage) },
      { path: 'tranzactii', title: 'Tranzacții · Pușculița', loadComponent: () => import('./pages/transactions.page').then((m) => m.TransactionsPage) },
      { path: 'bugete', title: 'Bugete · Pușculița', loadComponent: () => import('./pages/budgets.page').then((m) => m.BudgetsPage) },
      { path: 'familie', title: 'Familie · Pușculița', loadComponent: () => import('./pages/family.page').then((m) => m.FamilyPage) },
      { path: 'obiective', title: 'Obiective și investiții · Pușculița', loadComponent: () => import('./pages/goals.page').then((m) => m.GoalsPage) },
      { path: 'asistent', title: 'Asistent AI · Pușculița', loadComponent: () => import('./pages/assistant.page').then((m) => m.AssistantPage) },
      { path: 'rapoarte', title: 'Rapoarte · Pușculița', loadComponent: () => import('./pages/reports.page').then((m) => m.ReportsPage) },
      { path: 'setari', title: 'Setări · Pușculița', loadComponent: () => import('./pages/settings.page').then((m) => m.SettingsPage) },
    ],
  },
  // Orice altă adresă (greșită) duce la pagina principală.
  { path: '**', redirectTo: '' },
];
