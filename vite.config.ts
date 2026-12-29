import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { SvelteKitPWA } from '@vite-pwa/sveltekit';

function boundedNetworkOnlyPlugin() {
  return {
    requestWillFetch: async ({ request }: { request: Request }) => {
      if (
        typeof self !== 'undefined' &&
        self.navigator &&
        self.navigator.onLine === false
      ) {
        throw new TypeError('Offline');
      }

      const controller = new AbortController();
      setTimeout(() => controller.abort(), 2_000);
      return new Request(request, { signal: controller.signal });
    }
  };
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      // The offline fallback can be served at any application URL, including
      // deeply nested routes, so its client assets must stay root-relative.
      paths: {
        relative: false
      },
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true
      },

      // adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapters for a list.
      // If your environment is not supported, or you settled on a specific environment, switch out the adapter.
      // See https://svelte.dev/docs/kit/adapters for more information about adapters.
      adapter: adapter({ config: 'wrangler.jsonc', platformProxy: { configPath: 'wrangler.jsonc' } }),

      // Kit's own check runs before hooks and would reject the OAuth token endpoint, which AI
      // clients call without an Origin header. `src/hooks.server.ts` enforces a stricter check on
      // every other route instead; do not remove one without restoring the other.
      csrf: { trustedOrigins: ['*'] },

      typescript: {
        config: (config) => {
          config.include.push('../drizzle.config.ts');
        }
      }
    }),
    SvelteKitPWA({
      // Keep the worker rooted so registration also works from nested URLs.
      base: '/',
      // Prompt before activating a new shell so mid-log forms are not wiped.
      registerType: 'prompt',
      injectRegister: null,
      manifest: {
        name: 'Calorie Tracker',
        short_name: 'Calories',
        description: 'Personal calorie and macro tracker for fast food logging.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#f6f7f9',
        theme_color: '#172033',
        lang: 'en',
        categories: ['health', 'food', 'lifestyle'],
        shortcuts: [
          {
            name: 'Log breakfast',
            short_name: 'Breakfast',
            description: "Add food to today's breakfast.",
            url: '/launch/log?mealSlot=breakfast'
          },
          {
            name: 'Log lunch',
            short_name: 'Lunch',
            description: "Add food to today's lunch.",
            url: '/launch/log?mealSlot=lunch'
          },
          {
            name: 'Log dinner',
            short_name: 'Dinner',
            description: "Add food to today's dinner.",
            url: '/launch/log?mealSlot=dinner'
          },
          {
            name: 'Log snacks',
            short_name: 'Snacks',
            description: "Add food to today's snacks.",
            url: '/launch/log?mealSlot=snacks'
          }
        ],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        // SSR app: cache the client shell only. Live diary data stays network-only.
        navigateFallback: undefined,
        globPatterns: ['client/**/*.{js,css,ico,png,svg,webp,webmanifest}'],
        navigationPreload: true,
        runtimeCaching: [
          {
            // The MCP consent page fetches the AI app's details first, which can outlast the
            // offline timeout, and it is useless offline anyway.
            urlPattern: ({ request, url }) =>
              request.mode === 'navigate' && url.pathname !== '/authorize',
            handler: 'NetworkOnly',
            options: {
              precacheFallback: {
                fallbackURL: '/offline'
              },
              plugins: [boundedNetworkOnlyPlugin()]
            }
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/__data.json'),
            handler: 'NetworkOnly',
            options: {
              plugins: [boundedNetworkOnlyPlugin()]
            }
          }
        ]
      },
      devOptions: {
        enabled: false
      }
    })
  ],
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'client',
          sequence: { groupOrder: 0 },
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: 'chromium', headless: true }]
          },
          include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
          exclude: ['src/lib/server/**']
        }
      },

      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          sequence: { groupOrder: 1 },
          testTimeout: 20_000,
          maxWorkers: 4,
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
        }
      }
    ]
  }
});
