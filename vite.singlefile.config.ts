import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

const ROOT_DIR = import.meta.dirname;

function encodeFileAsDataUri(filePath: string, mimeType: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  const data = fs.readFileSync(filePath);
  return `data:${mimeType};base64,${data.toString('base64')}`;
}

function inlinePdfWorkerPlugin(): Plugin {
  const pdfWorkerFile = path.resolve(
    ROOT_DIR,
    'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'
  );
  return {
    name: 'symphony-inline-pdf-worker',
    enforce: 'pre',
    resolveId(source) {
      if (source.includes('pdf.worker.min.mjs?url')) {
        return '\0symphony-inline-pdf-worker';
      }
      return null;
    },
    load(id) {
      if (id === '\0symphony-inline-pdf-worker') {
        const dataUri = encodeFileAsDataUri(pdfWorkerFile, 'text/javascript');
        if (dataUri) {
          return `export default ${JSON.stringify(dataUri)};`;
        }
      }
      return null;
    },
  };
}

function symphonySingleFilePostPlugin(): Plugin {
  const publicDir = path.resolve(ROOT_DIR, 'public');
  const rootOutputHtml = path.resolve(ROOT_DIR, 'fang-of-justice.html');

  return {
    name: 'symphony-singlefile-html-post',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlKey = Object.keys(bundle).find((key) => key.endsWith('.html'));
      if (!htmlKey) return;
      const htmlAsset = bundle[htmlKey];
      if (!htmlAsset || htmlAsset.type !== 'asset') return;

      let html =
        typeof htmlAsset.source === 'string'
          ? htmlAsset.source
          : Buffer.from(htmlAsset.source).toString('utf8');

      // Inline public icons so the standalone HTML has zero external relative icon links
      const iconReplacements: Array<[string, string, string]> = [
        ['/favicon.png', path.join(publicDir, 'favicon.png'), 'image/png'],
        ['/icon.svg', path.join(publicDir, 'icon.svg'), 'image/svg+xml'],
        ['/apple-touch-icon.png', path.join(publicDir, 'apple-touch-icon.png'), 'image/png'],
      ];
      for (const [href, filePath, mime] of iconReplacements) {
        const dataUri = encodeFileAsDataUri(filePath, mime);
        if (dataUri) {
          html = html.replace(
            new RegExp(`href=["']${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'g'),
            `href="${dataUri}"`
          );
        }
      }

      const cssBlocks: string[] = [];
      const jsBlocks: string[] = [];

      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && fileName.endsWith('.css')) {
          const css =
            typeof item.source === 'string'
              ? item.source
              : Buffer.from(item.source).toString('utf8');
          const safeCss = css.replace(/<\/style/gi, '<\\/style');
          cssBlocks.push(`<style>${safeCss}</style>`);
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          html = html.replace(
            new RegExp(
              `<link[^>]*rel=["']stylesheet["'][^>]*href=["'][^"']*${escaped}["'][^>]*>\\s*`,
              'gi'
            ),
            ''
          );
          delete bundle[fileName];
        } else if (item.type === 'chunk' && item.isEntry && fileName.endsWith('.js')) {
          const safeJs = item.code.replace(/<\/script/gi, '<\\/script');
          jsBlocks.push(`<script type="module">${safeJs}</script>`);
          const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          html = html.replace(
            new RegExp(
              `<script[^>]*src=["'][^"']*${escaped}["'][^>]*>\\s*</script>\\s*`,
              'gi'
            ),
            ''
          );
          delete bundle[fileName];
        } else if (fileName !== htmlKey) {
          // Drop unused worker or extra emitted assets when creating portable HTML
          delete bundle[fileName];
        }
      }

      if (cssBlocks.length > 0) {
        html = html.replace('</head>', () => `${cssBlocks.join('\n')}\n</head>`);
      }
      const splashEmblemUri = encodeFileAsDataUri(
        path.join(publicDir, 'assets/aistudio/940b45aeadec4d2483d6b23b423d7531_628f5071.jpg'),
        'image/jpeg'
      );
      if (jsBlocks.length > 0) {
        const patchedJsBlocks = splashEmblemUri
          ? jsBlocks.map((block) =>
              block.replaceAll(
                '/assets/aistudio/940b45aeadec4d2483d6b23b423d7531_628f5071.jpg',
                splashEmblemUri
              )
            )
          : jsBlocks;
        html = html.replace('</body>', () => `${patchedJsBlocks.join('\n')}\n</body>`);
      }

      htmlAsset.source = html;
      fs.writeFileSync(rootOutputHtml, html, 'utf8');
    },
    closeBundle() {
      const tempOutDir = path.resolve(ROOT_DIR, 'dist-html');
      if (fs.existsSync(tempOutDir)) {
        fs.rmSync(tempOutDir, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), inlinePdfWorkerPlugin(), symphonySingleFilePostPlugin()],
    resolve: {
      alias: {
        '@': ROOT_DIR,
      },
    },
    build: {
      outDir: 'dist-html',
      emptyOutDir: true,
      assetsInlineLimit: 100 * 1024 * 1024,
      cssCodeSplit: false,
      rollupOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
  };
});
