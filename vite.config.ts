import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import tailwindcss from '@tailwindcss/vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
import { crossOriginIsolationHeaders } from './server/cross-origin-isolation.ts';
import { excalidrawSpanish } from './server/excalidraw-locale.ts';

const localAuthVariables = [
  'KARMANCOSID_ISSUER',
  'KARMANCOSID_CLIENT_ID',
  'KARMANCOSID_CLIENT_SECRET',
  'KARMANCOSID_REDIRECT_URI',
  'KNOTE_SESSION_SECRET',
  'KNOTE_MONGODB_URI',
  'KNOTE_MONGODB_DB',
  'KNOTE_ASSET_DIR',
];

function setCrossOriginIsolation(request: IncomingMessage, response: ServerResponse, next: Connect.NextFunction): void {
  // Like the production server: only HTML documents pick their embedder policy by browser.
  const document = request.headers['sec-fetch-dest'] === 'document' || (request.headers.accept ?? '').includes('text/html');
  for (const [name, value] of Object.entries(crossOriginIsolationHeaders(request.headers['user-agent'], { document }))) {
    response.setHeader(name, value);
  }
  next();
}

function crossOriginIsolation(): Plugin {
  return {
    name: 'knote-cross-origin-isolation',
    configureServer(server) { server.middlewares.use(setCrossOriginIsolation); },
    configurePreviewServer(server) { server.middlewares.use(setCrossOriginIsolation); },
  };
}

function localKarmancosAuth(): Plugin {
  return {
    name: 'knote-karmancos-auth-local',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const method = request.method ?? 'GET';
        const host = request.headers.host ?? 'localhost:5173';
        const protocol = request.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
        const requestUrl = new URL(request.url ?? '/', `${protocol}://${host}`);
        const authRoute = ['/auth/login', '/auth/callback', '/auth/session', '/auth/logout', '/auth/backchannel-logout'].includes(requestUrl.pathname);
        const cloudRoute = requestUrl.pathname.startsWith('/api/workspace')
          || requestUrl.pathname === '/api/live' || requestUrl.pathname.startsWith('/api/live/')
          || requestUrl.pathname.startsWith('/api/mcp')
          || requestUrl.pathname.startsWith('/api/oauth/') || requestUrl.pathname.startsWith('/.well-known/oauth-')
          || requestUrl.pathname.startsWith('/api/conflicts/')
          || requestUrl.pathname.startsWith('/api/shares/')
          || requestUrl.pathname.startsWith('/api/public/')
          || requestUrl.pathname.startsWith('/api/assets/');
        if (!authRoute && !cloudRoute) {
          return next();
        }

        try {
          const headers = new Headers();
          for (const [headerName, headerValue] of Object.entries(request.headers)) {
            if (headerName === 'host' || headerName === 'connection' || headerName === 'content-length' || Array.isArray(headerValue)) continue;
            if (typeof headerValue === 'string') headers.set(headerName, headerValue);
          }
          for (const headerName of ['cookie', 'origin', 'sec-fetch-site']) {
            const headerValue = request.headers[headerName];
            if (typeof headerValue === 'string') headers.set(headerName, headerValue);
          }

          let body: Buffer | undefined;
          if (method !== 'GET' && method !== 'HEAD') {
            const chunks: Buffer[] = [];
            for await (const chunk of request) chunks.push(Buffer.from(chunk));
            body = Buffer.concat(chunks);
          }

          const init: RequestInit & { duplex?: 'half' } = { method, headers };
          if (body?.length) {
            init.body = new Uint8Array(body);
            init.duplex = 'half';
          }
          const webRequest = new Request(requestUrl, init);
          const authResponse: Response = authRoute
            ? await (await server.ssrLoadModule('/server/karmancos-auth.ts')).handleAuthRequest(webRequest, requestUrl.pathname)
            : await (await server.ssrLoadModule('/server/cloud-router.ts')).handleCloudRequest(webRequest, requestUrl.pathname);
          response.statusCode = authResponse.status;
          authResponse.headers.forEach((value, name) => {
            if (name.toLowerCase() !== 'set-cookie') response.setHeader(name, value);
          });
          const cookies = authResponse.headers.getSetCookie?.() ?? [];
          if (cookies.length) response.setHeader('Set-Cookie', cookies);
          else if (authResponse.headers.has('set-cookie')) response.setHeader('Set-Cookie', authResponse.headers.get('set-cookie') ?? '');
          if (authResponse.headers.get('content-type')?.startsWith('text/event-stream') && authResponse.body) {
            const reader = authResponse.body.getReader();
            response.on('close', () => { void reader.cancel().catch(() => undefined); });
            for (let part = await reader.read(); !part.done; part = await reader.read()) response.write(part.value);
            response.end();
            return;
          }
          response.end(Buffer.from(await authResponse.arrayBuffer()));
        } catch {
          response.statusCode = 500;
          response.setHeader('Cache-Control', 'no-store');
          response.end('No se pudo procesar la solicitud de Karmancos ID.');
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const name of localAuthVariables) {
    if (process.env[name] === undefined && env[name] !== undefined) process.env[name] = env[name];
  }

  const spanish = () => excalidrawSpanish(fileURLToPath(new URL('./src/domain/whiteboard/excalidraw-es.json', import.meta.url)));
  return {
    plugins: [
      vue(), tailwindcss(), crossOriginIsolation(), localKarmancosAuth(),
      spanish(),
      viteStaticCopy({ targets: [{ src: 'node_modules/@excalidraw/excalidraw/dist/prod/fonts', dest: 'whiteboard', rename: { stripBase: 5 } }] }),
      viteStaticCopy({ targets: ['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((name) => ({
        src: `node_modules/pdfjs-dist/${name}`, dest: 'pdf-resources', rename: { stripBase: 2 },
      })) }),
    ],
    server: {
      strictPort: true,
    },
    // Pre-bundled dependencies skip regular plugins in development.
    optimizeDeps: { rolldownOptions: { plugins: [spanish()] } },
    build: {
      rolldownOptions: {
        onwarn(warning, warn) {
          // The whiteboard runs entirely in the browser, without React Server Components.
          if (warning.code === 'MODULE_LEVEL_DIRECTIVE'
            && warning.message.includes('"use client"')
            && /\/node_modules\/(?:@radix-ui|jotai)\//.test(warning.id ?? '')) return;
          warn(warning);
        },
        output: {
          // Cloudflare may still hold workers cached with the old per-browser embedder policy.
          // A new name per asset generation makes browsers fetch them again with the current header.
          assetFileNames: 'assets/[name]-[hash]-i2[extname]',
          codeSplitting: {
            groups: [
              { name: 'codemirror', test: /\/node_modules\/(?:@codemirror|codemirror|@lezer)\// },
              { name: 'whiteboard-react', test: /\/node_modules\/(?:react|react-dom|scheduler|@radix-ui|jotai|@floating-ui)\// },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
  };
});
