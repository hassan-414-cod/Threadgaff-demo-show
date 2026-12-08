import { ApplicationConfig, inject, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, Router, withComponentInputBinding, withPreloading, PreloadAllModules, withViewTransitions } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { retryGetInterceptor } from './core/interceptors/retry-get.interceptor';
import { cacheGetInterceptor } from './core/interceptors/cache-get.interceptor';
import { provideScrollToTopOnPathChange } from './core/scroll-to-top';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withPreloading(PreloadAllModules),
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated: ({ transition }) => {
          // A cancelled transition (a quick second click) rejects these: nothing is wrong, keep the console clean.
          transition.ready.catch(() => {});
          transition.finished.catch(() => {});
          transition.updateCallbackDone.catch(() => {});
          // Same page, other query (a catalogue tab, a colour, a product in the Designer): no page fade.
          const router = inject(Router);
          const target = router.getCurrentNavigation()?.finalUrl;
          if (target && router.isActive(target, { paths: 'exact', matrixParams: 'exact', fragment: 'ignored', queryParams: 'ignored' })) {
            transition.skipTransition();
          }
        },
      }),
    ),
    provideScrollToTopOnPathChange(),
    provideHttpClient(withInterceptors([cacheGetInterceptor, authInterceptor, retryGetInterceptor])),
    provideAnimationsAsync(),
  ],
};
