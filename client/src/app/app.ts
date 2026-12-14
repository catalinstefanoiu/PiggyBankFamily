/**
 * app.ts — componenta rădăcină (prima componentă pe care o pornește Angular).
 *
 * Nu afișează nimic propriu: conține doar <router-outlet />, „locul” în care
 * routerul pune pagina curentă (login sau rama aplicației cu paginile ei).
 */
import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ThemeService } from './core/state.service';

// @Component spune lui Angular că această clasă este o componentă:
//  - selector: eticheta HTML (<app-root>) din index.html unde apare;
//  - imports: ce alte componente/directive folosește șablonul;
//  - template: HTML-ul componentei.
@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  // Pornim tema (luminoasă / întunecată) de la început, inclusiv pe /login.
  private readonly theme = inject(ThemeService);
}
