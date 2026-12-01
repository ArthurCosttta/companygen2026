import JSZip from 'jszip';
import { authenticatedFetch } from '@/services/supabase-client';
import type { BusinessProfile } from '@/schemas/profile.schema';
import type { WhatsappRuntimeStatus } from '@/hooks/useConnectionPhase';
import type { CgStorefrontCompiledState } from '@/hooks/useCgStorefrontCompiler';
import {
  sanitizePublicStorefrontHtml,
  resolveExportIndexHtml,
} from '../../../../shared/storefront-public-export.mjs';

export { sanitizePublicStorefrontHtml, resolveExportIndexHtml };

const SAFE_CSS_HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function safeCssHex(val: unknown, fallback = '#0B4DB8'): string {
  const clean = String(val ?? '').trim();
  return SAFE_CSS_HEX_RE.test(clean) ? clean : fallback;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function appendOfflineAndHostingFiles(
  zip: JSZip,
  {
    storeName,
    accentHex,
    surfaceHex,
    inkHex,
  }: {
    storeName: string;
    accentHex?: string;
    surfaceHex?: string;
    inkHex?: string;
  },
): void {
  const safeStoreName = escapeHtml(storeName || 'Minha Loja');
  const safeAccent = safeCssHex(accentHex, '#0B4DB8');
  const safeSurface = safeCssHex(surfaceHex, '#F8FAFC');
  const safeInk = safeCssHex(inkHex, '#0F172A');

  const psScript = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "$root = [System.IO.Path]::GetFullPath((Get-Location).Path).TrimEnd([char]92)",
    "$sep = [System.IO.Path]::DirectorySeparatorChar",
    "$mime = @{",
    "  '.html' = 'text/html; charset=utf-8'; '.htm' = 'text/html; charset=utf-8'",
    "  '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'",
    "  '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'",
    "  '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'; '.gif' = 'image/gif'; '.avif' = 'image/avif'",
    "  '.woff2' = 'font/woff2'; '.txt' = 'text/plain; charset=utf-8'",
    "}",
    "$probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)",
    "$probe.Start(); $port = $probe.LocalEndpoint.Port; $probe.Stop()",
    "$listener = [System.Net.HttpListener]::new()",
    "$prefix = 'http://127.0.0.1:' + $port + '/'",
    "$listener.Prefixes.Add($prefix)",
    "$listener.Start()",
    "$url = $prefix + 'index.html'",
    "Write-Host ('[CompanyGen] Vitrine servida em ' + $url)",
    "Write-Host '[CompanyGen] Conjunto ativo: index.html + styles.css + app.js + pages/ + assets/'",
    "Write-Host '[CompanyGen] Mantenha esta janela aberta enquanto navega. Feche ou aperte CTRL+C para encerrar.'",
    "if (-not $env:CG_BAT_NO_BROWSER) { Start-Process $url }",
    "while ($listener.IsListening) {",
    "  $ctx = $listener.GetContext()",
    "  try {",
    "    $rawPath = $ctx.Request.Url.AbsolutePath",
    "    $rel = [System.Uri]::UnescapeDataString($rawPath).TrimStart('/')",
    "    if ([string]::IsNullOrWhiteSpace($rel)) { $rel = 'index.html' }",
    "    $segs = $rel -split '/'",
    "    $bad = $segs | Where-Object { $_ -eq '..' -or $_.StartsWith('.') }",
    "    $cand = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($root, ($rel -replace '/', $sep)))",
    "    $status = 404; $ctype = 'text/plain; charset=utf-8'; $bytes = [System.Text.Encoding]::UTF8.GetBytes('Arquivo nao encontrado')",
    "    if ((-not $bad) -and $cand.StartsWith($root + $sep, [System.StringComparison]::OrdinalIgnoreCase)) {",
    "      if (Test-Path -LiteralPath $cand -PathType Container) { $cand = [System.IO.Path]::Combine($cand, 'index.html') }",
    "      if (Test-Path -LiteralPath $cand -PathType Leaf) {",
    "        $ext = [System.IO.Path]::GetExtension($cand).ToLowerInvariant()",
    "        if ($mime.ContainsKey($ext)) {",
    "          $status = 200; $ctype = $mime[$ext]; $bytes = [System.IO.File]::ReadAllBytes($cand)",
    "        } else {",
    "          $status = 403; $bytes = [System.Text.Encoding]::UTF8.GetBytes('Tipo de arquivo nao permitido')",
    "        }",
    "      } elseif (Test-Path -LiteralPath ([System.IO.Path]::Combine($root, '404.html')) -PathType Leaf) {",
    "        $ctype = 'text/html; charset=utf-8'; $bytes = [System.IO.File]::ReadAllBytes([System.IO.Path]::Combine($root, '404.html'))",
    "      }",
    "    } else {",
    "      $status = 400; $bytes = [System.Text.Encoding]::UTF8.GetBytes('Requisicao invalida')",
    "    }",
    "    $ctx.Response.StatusCode = $status",
    "    $ctx.Response.ContentType = $ctype",
    "    $ctx.Response.Headers['Cache-Control'] = 'no-store'",
    "    $ctx.Response.ContentLength64 = $bytes.Length",
    "    if ($ctx.Request.HttpMethod -ne 'HEAD' -and $bytes.Length -gt 0) {",
    "      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)",
    "    }",
    "    $ctx.Response.OutputStream.Close()",
    "  } catch {}",
    "}",
  ].join('\r\n');
  zip.file('abrir-vitrine.ps1', psScript);

  const abrirBat = [
    '@echo off',
    'setlocal',
    'chcp 65001 >nul 2>&1',
    'cd /d "%~dp0"',
    '',
    'if not exist "index.html" goto :missing_files',
    'if not exist "abrir-vitrine.ps1" goto :fallback_direct',
    'goto :start_server',
    '',
    ':missing_files',
    'echo [CompanyGen] Arquivo index.html nao encontrado nesta pasta.',
    'echo Extraia TODO o conteudo do arquivo .ZIP antes de abrir ABRIR-VITRINE.bat.',
    'pause',
    'exit /b 1',
    '',
    ':start_server',
    'echo [CompanyGen] Carregando vitrine completa (HTML, CSS, JS e imagens)...',
    'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0abrir-vitrine.ps1"',
    'if errorlevel 1 goto :fallback_direct',
    'exit /b 0',
    '',
    ':fallback_direct',
    'echo [CompanyGen] Abrindo index.html diretamente no navegador...',
    'start "" "%~dp0index.html"',
    'exit /b 0',
    '',
  ].join('\r\n');
  zip.file('ABRIR-VITRINE.bat', abrirBat);

  zip.file(
    '_redirects',
    ['/home /index.html 301', '/vitrine /index.html 301', '/index /index.html 301', ''].join('\n'),
  );

  zip.file(
    'vercel.json',
    JSON.stringify(
      {
        $schema: 'https://openapi.vercel.sh/vercel.json',
        cleanUrls: true,
        trailingSlash: false,
        headers: [
          {
            source: '/assets/(.*)',
            headers: [
              { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
              { key: 'X-Content-Type-Options', value: 'nosniff' },
            ],
          },
          {
            source: '/(.*)',
            headers: [{ key: 'X-Content-Type-Options', value: 'nosniff' }],
          },
        ],
      },
      null,
      2,
    ) + '\n',
  );

  zip.file(
    '.htaccess',
    [
      'DirectoryIndex index.html',
      'Options -Indexes',
      '<IfModule mod_headers.c>',
      '  Header set X-Content-Type-Options "nosniff"',
      '</IfModule>',
      '<IfModule mod_rewrite.c>',
      '  RewriteEngine On',
      '  RewriteCond %{REQUEST_FILENAME} !-f',
      '  RewriteCond %{REQUEST_FILENAME} !-d',
      '  RewriteCond %{REQUEST_FILENAME}.html -f',
      '  RewriteRule ^(.+?)/?$ $1.html [L]',
      '  RewriteCond %{REQUEST_FILENAME} !-f',
      '  RewriteCond %{REQUEST_FILENAME} !-d',
      '  RewriteRule ^ 404.html [L]',
      '</IfModule>',
      'ErrorDocument 404 /404.html',
      '',
    ].join('\n'),
  );

  zip.file(
    '404.html',
    `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Página não encontrada — ${safeStoreName}</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:${safeSurface};color:${safeInk}}
    .card{max-width:460px;width:100%;background:#fff;border:1px solid rgba(15,23,42,.1);border-radius:20px;padding:32px;text-align:center;box-shadow:0 16px 36px -20px rgba(15,23,42,.22)}
    .tag{display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(15,23,42,.06);font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${safeAccent};margin-bottom:12px}
    h1{margin:0 0 10px;font-size:24px;line-height:1.2}
    p{margin:0 0 22px;color:#475569;font-size:14px;line-height:1.5}
    .btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;border-radius:999px;background:${safeAccent};color:#fff;font-weight:700;font-size:14px;text-decoration:none}
  </style>
</head>
<body>
  <main class="card">
    <span class="tag">${safeStoreName}</span>
    <h1>Página não encontrada</h1>
    <p>O endereço acessado não existe ou foi movido. Volte para a vitrine principal para ver os itens disponíveis.</p>
    <a id="cg-back-home" class="btn" href="/">Voltar para a Vitrine</a>
  </main>
  <script>if(location.protocol==='file:'){var l=document.getElementById('cg-back-home');if(l)l.setAttribute('href','index.html');}</script>
</body>
</html>
`,
  );

  zip.file(
    'LEIA-ME-HOSPEDAGEM.txt',
    [
      `VITRINE ESTÁTICA — ${String(storeName || 'Minha Loja').replace(/[\r\n]+/g, ' ')}`,
      '============================================================',
      '',
      '1) ABRIR NO WINDOWS (OFFLINE / LOCAL)',
      '   a) Extraia TODO o conteúdo deste arquivo .ZIP para uma pasta no seu computador',
      '      (não execute diretamente de dentro do ZIP).',
      '   b) Dê um duplo clique no arquivo ABRIR-VITRINE.bat.',
      '   c) O navegador abrirá sua loja completa com catálogo e calculadora offline.',
      '',
      '2) PUBLICAÇÃO GRÁTIS EM 1 CLIQUE (NETLIFY DROP / CLOUDFLARE PAGES / VERCEL)',
      '   - Netlify Drop: acesse https://app.netlify.com/drop e arraste a pasta extraída.',
      '     (O arquivo _redirects e 404.html já estão configurados.)',
      '   - Cloudflare Pages: crie um projeto "Direct Upload" e envie a pasta extraída.',
      '   - Vercel: faça deploy da pasta extraída (o arquivo vercel.json já está incluído).',
      '',
      '3) HOSPEDAGEM TRADICIONAL (HOSTINGER / CPANEL / APACHE)',
      '   - Envie todo o conteúdo da pasta extraída para dentro de public_html/ usando o',
      '     Gerenciador de Arquivos ou FTP.',
      '   - Importante: ative "Mostrar arquivos ocultos (dotfiles)" para garantir que o',
      '     arquivo .htaccess seja enviado junto.',
      '',
    ].join('\r\n'),
  );
}

async function resolveImageAsUint8Array(
  url: string,
  owner?: string,
): Promise<{ ext: string; bytes: Uint8Array } | null> {
  if (!url) return null;
  if (/^data:image\/svg\+xml/i.test(url)) return null;
  if (url.startsWith('data:image/')) {
    try {
      const match = url.match(/^data:image\/(png|jpe?g|webp|gif|avif);base64,([a-z0-9+/=\s_-]+)$/i);
      if (!match) return null;
      const extRaw = match[1].toLowerCase().replace('jpeg', 'jpg');
      const normalizedB64 = match[2].replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
      const binary = atob(normalizedB64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return { ext: extRaw || 'png', bytes };
    } catch {
      return null;
    }
  }
  if (/\.svg(?:[?#].*)?$/i.test(url)) return null;
  try {
    const fetchUrl = url.startsWith('/media/') && owner ? `/api/whatsapp${url}` : url;
    const timeoutSignal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(2500)
        : undefined;
    const res = fetchUrl.startsWith('/api/') && owner
      ? await authenticatedFetch(fetchUrl, { method: 'GET', signal: timeoutSignal }, owner).catch(() =>
          fetch(fetchUrl, { signal: timeoutSignal }),
        )
      : await fetch(fetchUrl, { signal: timeoutSignal });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || 'image/jpeg').toLowerCase();
    if (contentType.includes('svg')) return null;
    const ext = contentType.includes('png')
      ? 'png'
      : contentType.includes('webp')
        ? 'webp'
        : contentType.includes('gif')
          ? 'gif'
          : contentType.includes('avif')
            ? 'avif'
            : 'jpg';
    const buffer = await res.arrayBuffer();
    return { ext, bytes: new Uint8Array(buffer) };
  } catch {
    return null;
  }
}

export async function buildFaithfulStorefrontZip({
  profile,
  owner,
  onProgress,
  stateDoc: providedState,
}: {
  profile: BusinessProfile;
  runtimeStatus?: WhatsappRuntimeStatus | null;
  owner?: string;
  onProgress?: (pct: number) => void;
  stateDoc?: CgStorefrontCompiledState | null;
}): Promise<{ blob: Blob; filename: string; fileCount: number; assetCount: number; draft: boolean }> {
  if (!owner || owner === 'default') {
    throw new Error('Entre na sua conta para exportar o pacote editorial.');
  }

  let stateDoc = providedState;
  if (!stateDoc) {
    const response = await authenticatedFetch('/api/workspace/cg1/state', { method: 'GET', cache: 'no-store' }, owner);
    if (!response.ok) throw new Error('Não foi possível carregar o pacote da vitrine. Reabra Minha Loja e tente novamente.');
    stateDoc = (await response.json().catch(() => null))?.stateDoc;
  }
  if (
    stateDoc?.rendererMode !== 'editorial_html_v18' ||
    stateDoc?.promptId !== 'estacao2_editorial_html_v18' ||
    !stateDoc?.promptHashes?.storefront ||
    typeof stateDoc?.htmlPublic !== 'string' ||
    !stateDoc.htmlPublic.trim()
  ) {
    throw new Error('Gere a vitrine editorial personalizada antes de exportar o pacote.');
  }
  const draft = stateDoc.staleCatalog === true || stateDoc.staleWhatsapp === true || !stateDoc.whatsappPack;

  const zip = new JSZip();
  const storeName = profile.business?.name?.trim() || 'Minha Loja';
  const assetFolder = zip.folder('assets');
  let assetCount = 0;
  const assetPaths = new Map<string, string>();
  const rawPages: Record<string, string> = { 'vitrine.html': stateDoc.htmlPublic };
  for (const [filename, html] of Object.entries(stateDoc.extraPages || {})) {
    if (/^[a-z0-9-]+\.html$/i.test(filename) && typeof html === 'string' && html.trim()) {
      rawPages[filename] = html;
    }
  }
  onProgress?.(20);

  async function localizeAssets(html: string): Promise<string> {
    const urls = Array.from(new Set(
      Array.from(html.matchAll(/["']((?:https?:\/\/[^"']+)?\/(?:api\/store-molde|media)\/[^"'\s)]+)["']/gi))
        .map((match) => match[1]),
    ));
    let output = html;
    for (const url of urls) {
      let relativePath = assetPaths.get(url);
      if (!relativePath) {
        const image = await resolveImageAsUint8Array(url, owner);
        if (!image || !assetFolder) continue;
        assetCount += 1;
        relativePath = `assets/editorial-${assetCount}.${image.ext}`;
        assetFolder.file(`editorial-${assetCount}.${image.ext}`, image.bytes);
        assetPaths.set(url, relativePath);
      }
      output = output.split(url).join(relativePath);
    }
    return sanitizePublicStorefrontHtml(output);
  }

  const pages: Record<string, string> = {};
  for (const [filename, html] of Object.entries(rawPages)) {
    pages[filename] = await localizeAssets(html);
  }
  const { indexHtml } = resolveExportIndexHtml({ publicHtml: pages['vitrine.html'], fallbackHtml: '' });
  zip.file('index.html', indexHtml);
  for (const [filename, html] of Object.entries(pages)) zip.file(filename, html);
  if (stateDoc.whatsappPack) zip.file('whatsapp-pack.json', JSON.stringify(stateDoc.whatsappPack, null, 2));
  if (draft) {
    zip.file('ATENCAO-RASCUNHO.txt', [
      'Este ZIP é uma cópia da última versão gerada da vitrine.',
      'Há alterações posteriores na ficha da loja ou no atendimento.',
      'A página e o Pack WhatsApp deste arquivo podem estar desatualizados.',
      'No CompanyGen, use Publicar vitrine ou Atualizar vitrine antes de hospedar esta cópia.',
      '',
    ].join('\r\n'));
  }
  appendOfflineAndHostingFiles(zip, {
    storeName,
    accentHex: profile.brand?.primaryColor,
  });
  onProgress?.(90);
  const blob = await zip.generateAsync({ type: 'blob' });
  onProgress?.(100);
  const safeSlug = (profile.publishedStore?.publicSlug || storeName)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '') || 'minha-loja';
  return {
    blob,
    filename: `vitrine-${safeSlug}${draft ? '-rascunho' : ''}.zip`,
    fileCount: Object.values(zip.files).filter((file) => !file.dir).length,
    assetCount,
    draft,
  };
}
