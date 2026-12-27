import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { copyInPageScript } from '@estiva-app/platform/copy-in-page'
import { keptPage } from '@estiva-app/platform/kept-page'
import { savedScreenScript } from '@estiva-app/platform/saved-screen'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { COPY_IN_PAGE } from './src/relay/deviceCopyNames'

/**
 * The commit a bundle is built from, for its error reports (PROD-4): CI's
 * `GITHUB_SHA`, or this checkout's HEAD. Sentry names an error new or back by it.
 */
function release(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

const RELEASE = release()

/**
 * `/version.json` names the commit this bundle is built from, so a check after
 * a deploy (`/land`, the smoke test) knows it is looking at the new build and
 * not the old one. deploy/nginx.conf serves it uncached.
 */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({ app: 'leaf', commit: RELEASE })}\n`,
      })
    },
  }
}

/**
 * The script that shows a screen as it was last seen, before the app has loaded (`src/lib/savedScreen.ts`). In the
 * app's own page only: the signed-out page shows nothing of anybody.
 */
function savedScreenInPage(): Plugin {
  return {
    name: 'saved-screen',
    transformIndexHtml: (_html, { filename }) =>
      filename.endsWith('/index.html') ? [{ tag: 'script', children: savedScreenScript('leaf'), injectTo: 'body' }] : [],
  }
}

/**
 * The script that starts reading this device's copy as the page arrives: before a stylesheet can hold it up, and after
 * the charset, which a browser looks for in a page's first 1024 bytes.
 */
function copyReadInPage(): Plugin {
  const charset = '<meta charset="UTF-8" />'
  return {
    name: 'copy-read-in-page',
    transformIndexHtml: (html, { filename }) => {
      if (!filename.endsWith('/index.html')) return html
      if (!html.includes(charset)) throw new Error('index.html has no charset to put the script after')
      return html.replace(charset, () => `${charset}\n    <script>${copyInPageScript(COPY_IN_PAGE)}</script>`)
    },
  }
}

/**
 * The oldest version of Leaf a device may still open from its kept page. Raise it by one in the release that must take
 * everyone off every version before it: a tab opened on one of those reloads into the release, even if its own code
 * does not run. An ordinary release leaves it alone.
 *
 * Undoing a release: a revert alone still opens the bad version once more, so raise this in the revert too. The kept page
 * itself is never undone by reverting it: a missing `/sw.js` removes nothing. Give `keptPage` `remove: true`, and leave it in.
 */
const OLDEST_KEPT = 2

/**
 * The app's own code is fetched with the page, not once sign-in is settled: `main.tsx` still decides when it runs, and a
 * preloaded module does not run by itself (LEAFO-6). Without it, a reopened page waits for the code to be found.
 */
function appWithThePage(): Plugin {
  return {
    name: 'app-with-the-page',
    transformIndexHtml: {
      order: 'post',
      handler: (html, { filename, bundle }) => {
        if (!bundle || !filename.endsWith('/index.html')) return []
        const app = Object.values(bundle).find((file) => file.type === 'chunk' && file.facadeModuleId?.endsWith('/src/App.tsx'))
        if (!app) throw new Error('no chunk of its own for src/App.tsx: main.tsx imports it once sign-in is settled')
        const files = new Set<string>()
        const add = (name: string) => {
          const chunk = bundle[name]
          if (files.has(name) || chunk?.type !== 'chunk') return
          files.add(name)
          chunk.imports.forEach(add)
        }
        add(app.fileName)
        return [...files]
          .filter((name) => !html.includes(name))
          .map((name) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${name}` }, injectTo: 'head' as const }))
      },
    },
  }
}

// `react` is deduped because @estiva-app/ui declares it a peer: two copies in one
// tree is the "invalid hook call" crash, and it appears at runtime.
export default defineConfig({
  plugins: [
    react(),
    versionFile(),
    savedScreenInPage(),
    copyReadInPage(),
    appWithThePage(),
    // `/signed-out.html` clears what an app keeps, so it always comes from the server.
    keptPage({ version: RELEASE, oldest: OLDEST_KEPT, never: ['/signed-out.html'] }),
  ],
  define: {
    'import.meta.env.VITE_LEAF_RELEASE': JSON.stringify(RELEASE),
  },
  // Served beside the bundle so Sentry turns a report's frames into readable
  // code (PROD-4). The repo is public, so they show nothing new.
  build: {
    sourcemap: true,
    // The signed-out page is a page of its own: it starts none of the app (LEAFO-12).
    rollupOptions: { input: { main: 'index.html', signedOut: 'signed-out.html' } },
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    dedupe: ['react', 'react-dom'],
  },
  test: {
    environment: 'jsdom',
  },
})
