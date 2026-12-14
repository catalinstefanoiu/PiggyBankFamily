/**
 * main.ts — punctul de pornire al aplicației (primul fișier executat în browser).
 *
 * Pornește („bootstrap”) componenta rădăcină App cu configurația din app.config.ts
 * (rute, Angular Material, service worker). Dacă pornirea eșuează, eroarea apare în consolă.
 */
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
