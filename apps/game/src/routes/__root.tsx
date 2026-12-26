import { startAnalytics } from '@simten/shared/analytics';
import { createRootRoute, HeadContent, Scripts, useMatches } from '@tanstack/react-router';
import { useEffect } from 'react';
import Header from '../components/Header';
import { NEWCOMER_REDIRECT_SCRIPT } from '../game/newcomer';

import appCss from '../styles.css?url';

const THEME_INIT_SCRIPT = `(function(){try{var stored=window.localStorage.getItem('theme');var mode=(stored==='light'||stored==='dark'||stored==='auto')?stored:'dark';var prefersDark=window.matchMedia('(prefers-color-scheme: dark)').matches;var resolved=mode==='auto'?(prefersDark?'dark':'light'):mode;var root=document.documentElement;root.classList.remove('light','dark');root.classList.add(resolved);if(mode==='auto'){root.removeAttribute('data-theme')}else{root.setAttribute('data-theme',mode)}root.style.colorScheme=resolved;}catch(e){}})();`;

const TITLE = 'Simten | Build a computer in your browser';
const DESCRIPTION =
  'Wire logic gates in your browser, level by level, until you have a working CPU. Free, nothing to install.';
export const SITE_URL = 'https://app.simten.dev';
/** The journey's map: the app's one indexed page. */
export const MAP_URL = `${SITE_URL}/computer`;
const OG_IMAGE = `${SITE_URL}/og-default.png`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: TITLE },
      { name: 'description', content: DESCRIPTION },
      // Added to a home screen, the game opens without the browser's bars.
      // iOS still reads its own tags for that, alongside the manifest.
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'Simten' },
      // The browser's own bars, and the status bar of the home screen app,
      // take the page's dark default background rather than a white strip.
      // One value: the theme is the game's own toggle, not the phone's
      // setting, so a light/dark media pair would pick the wrong one.
      { name: 'theme-color', content: '#111113' },
      // The campaign is meant to be passed around, and a link with no preview
      // card is a much weaker share than one with a title and an image.
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: TITLE },
      { property: 'og:description', content: DESCRIPTION },
      { property: 'og:url', content: MAP_URL },
      { property: 'og:image', content: OG_IMAGE },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      // Describes the image, which is the wordmark and nothing else. Repeating
      // the description here would make a screen reader say it twice.
      { property: 'og:image:alt', content: 'Simten' },
      { property: 'og:site_name', content: 'Simten' },
      // `summary_large_image` rather than `summary`: with a 1200x630 card the
      // small variant crops it to a square thumbnail beside the text.
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: TITLE },
      { name: 'twitter:description', content: DESCRIPTION },
      { name: 'twitter:image', content: OG_IMAGE },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/manifest.json' },
    ],
  }),
  shellComponent: RootDocument,
});

/**
 * The level page is a tool screen: full viewport, its own top bar, no site
 * nav. It opts out with `staticData: { skipDefaultChrome: true }`, the same
 * mechanism apps/web uses for /circuit.
 */
function Chrome({ children }: { children: React.ReactNode }) {
  const matches = useMatches();
  const skip = matches.some(
    (m) => (m.staticData as { skipDefaultChrome?: boolean } | undefined)?.skipDefaultChrome,
  );
  if (skip) return <>{children}</>;
  return (
    <>
      <Header />
      {children}
    </>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  useEffect(() => startAnalytics('game', { production: import.meta.env.PROD }), []);
  return (
    // Dark by default, matching simten.dev/circuit.
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* Ahead of HeadContent, so a redirect fires before the stylesheet or
            any preload is requested. */}
        <script
          dangerouslySetInnerHTML={{ __html: NEWCOMER_REDIRECT_SCRIPT + THEME_INIT_SCRIPT }}
        />
        <HeadContent />
      </head>
      <body className="font-sans antialiased">
        {/* Player source compiles and runs in the sandbox iframe, never here:
            the page-wide sandbox @simten/react makes for the first circuit. */}
        <Chrome>{children}</Chrome>
        <Scripts />
      </body>
    </html>
  );
}
