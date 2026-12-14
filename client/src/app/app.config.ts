/**
 * app.config.ts — configurația aplicației Angular: rutele (paginile), setările Angular Material
 * și service worker-ul care face aplicația instalabilă pe telefon (PWA).
 * Firebase se pornește separat, în core/firebase.ts.
 */
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { routes } from './app.routes';
import { MATERIAL_PROVIDERS } from './core/material';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(), // erorile neprinse ajung în consolă
    provideRouter(routes, withComponentInputBinding()),
    ...MATERIAL_PROVIDERS,
    // Service worker (PWA): păstrează aplicația în cache, ca să se deschidă rapid și fără internet.
    // Doar în versiunea de producție (npm run build), nu în timpul dezvoltării.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
