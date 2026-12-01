import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { parseUniversalSpreadsheet } from '../shared/xlsx/core.mjs';

function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

async function buildStyledXlsx(sheets) {
  const zip = new JSZip();

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0B4DB8"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;

  const sheetEntries = [];
  const relEntries = [];
  const contentTypeEntries = [];

  sheets.forEach((sheet, sheetIdx) => {
    const num = sheetIdx + 1;
    const allRows = [sheet.headers, ...sheet.rows];
    const colCount = sheet.headers.length;
    const widths = new Array(colCount).fill(18);

    for (const r of allRows) {
      for (let c = 0; c < colCount; c += 1) {
        const txt = String(r[c] ?? '');
        const longestLine = Math.max(...txt.split('\n').map((s) => s.length), 0);
        widths[c] = Math.min(54, Math.max(widths[c], Math.ceil(longestLine * 0.95) + 4));
      }
    }

    const colsXml = widths
      .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
      .join('');

    const rowsXml = allRows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const isHeader = rIdx === 0;
        const cellsXml = Array.from({ length: colCount }, (_, cIdx) => {
          const ref = `${colLetter(cIdx)}${rowNum}`;
          const raw = row[cIdx];
          if (typeof raw === 'number' && Number.isFinite(raw) && !isHeader) {
            const style = rIdx % 2 === 0 ? 2 : 0;
            return `<c r="${ref}" s="${style}"><v>${raw}</v></c>`;
          }
          const style = isHeader ? 1 : cIdx === 0 ? 3 : rIdx % 2 === 0 ? 2 : 0;
          return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${escapeXml(raw ?? '')}</t></is></c>`;
        }).join('');
        const ht = isHeader ? 26 : Math.min(90, Math.max(20, Math.ceil(Math.max(...row.map((v) => String(v ?? '').length), 20) / 48) * 14 + 6));
        return `<row r="${rowNum}" ht="${ht}" customHeight="1">${cellsXml}</row>`;
      })
      .join('');

    const lastRef = `${colLetter(colCount - 1)}${allRows.length}`;
    const wsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  <autoFilter ref="A1:${lastRef}"/>
</worksheet>`;

    zip.file(`xl/worksheets/sheet${num}.xml`, wsXml);
    sheetEntries.push(
      `<sheet name="${escapeXml(sheet.name.slice(0, 31))}" sheetId="${num}" r:id="rId${num}"/>`,
    );
    relEntries.push(
      `<Relationship Id="rId${num}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`,
    );
    contentTypeEntries.push(
      `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
  });

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetEntries.join('')}</sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${relEntries.join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.style+xml"/>
  ${contentTypeEntries.join('\n  ')}
</Types>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('xl/workbook.xml', workbookXml);
  zip.file('xl/_rels/workbook.xml.rels', workbookRelsXml);
  zip.file('xl/styles.xml', stylesXml);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const SHEETS = [
  {
    name: 'Acoes_e_Enderecos',
    headers: [
      'ID_Acao',
      'Dominio',
      'Acao_Usuario_ou_Sistema',
      'Origem_UI_Componente',
      'Bridge_Cliente_ou_Evento',
      'Rota_API_ou_Canal_IPC',
      'Handler_Servidor_ou_Desktop',
      'Propriedades_Obrigatorias',
      'Persistencia_Local_Cloud',
      'Efeitos_Colaterais_Obrigatorios',
      'Invariante_Critica',
    ],
    rows: [
      // Autenticacao & Acesso
      [
        'ACT-AUTH-01',
        'Autenticacao',
        'Login com email/senha ou Google OAuth via Supabase',
        'src/components/auth/AuthFlowView.tsx',
        'supabase.auth.signInWithPassword / getSession em src/services/supabase-client.ts',
        'Supabase Auth + GET /api/profile',
        'server/workspace.mjs (requireAuthUser)',
        'JWT Bearer valido + user.id UUID',
        'cg_business_profile + cg_credit_accounts',
        'Carrega workspace, verifica onboarding.storeGenerated e abre Loja ou Onboarding',
        'Sessao real Supabase priorizada sobre cg_local_showcase_session_v1',
      ],
      [
        'ACT-AUTH-02',
        'Autenticacao',
        'Entrar com codigo de convite ou modo Showcase sandbox',
        'src/components/views/access/AccessCodeView.tsx',
        'authenticatedFetch -> saveLocalShowcaseSession (src/services/supabase-client.ts:56)',
        'POST /api/access/validate | POST /api/access/redeem | POST /api/access/local-showcase-login',
        'server/access-and-checkout.mjs:1456,1541,2058',
        'code normalizado (ex: AI10-TECH-APEX) + rate limit IP',
        'cg_access_codes + credits_ledger.json + _shared_access_codes.json',
        'Dispara window event companygen:local-showcase-auth',
        'Token cg-local-showcase.* sempre usa workspace local (workspace.mjs:388)',
      ],
      [
        'ACT-AUTH-03',
        'Autenticacao',
        'Entrar sem conta (Convidado) e vincular email definitivo',
        'src/components/auth/GuestClaimEmailModal.tsx',
        'saveLocalShowcaseSession / supabase.auth.signUp',
        'POST /api/access/guest-start -> POST /api/access/claim-email',
        'server/access-and-checkout.mjs:1280,1698 (migrateGuestWorkspaceDirectory)',
        'guestUserId + targetEmail + credits_ledger',
        'Migra workspaces/<guest> para Supabase UUID real',
        'Dispara companygen:local-showcase-auth e recarrega App.tsx',
        'Nao pode perder slug publicado nem fotos ao migrar pasta guest',
      ],
      [
        'ACT-AUTH-04',
        'Autenticacao',
        'Excluir conta e apagar todos os dados do workspace',
        'src/components/views/settings/SettingsView.tsx (confirm-delete-account-btn)',
        'authenticatedFetch em SettingsView',
        'POST /api/account/delete',
        'server/workspace.mjs:2479',
        'Confirmacao textual + Bearer token valido',
        'Remove diretorio workspaces/<uid> e registros Supabase',
        'clearLocalShowcaseSession + supabase.auth.signOut()',
        'Irreversivel: deve limpar sessao local e Storage',
      ],

      // Onboarding & Catalogo
      [
        'ACT-ONB-01',
        'Onboarding',
        'Analisar @Instagram, loja e importar planilha (.xlsx/.csv/.xls)',
        'src/components/views/onboarding/OnboardingIgnitionView.tsx',
        'parseSpreadsheetFile / xlsx-io.ts -> authenticatedFetch',
        'POST /api/instagram/analyze | POST /api/store-molde/analyze-brief | POST /api/ai/spreadsheet/transform-catalog',
        'server/storefront-molde-fs.mjs:1568 + server/ai-spreadsheet-engine.mjs:918',
        'business.name, niche, products[] (priceCents inteiro >= 0)',
        'profile.json + catalog.json + cg_business_profile',
        'Preenche topGroups, flagshipProduct e perguntas especificas da loja',
        'Sem lorem ipsum, sem mockup "Sofia" nos arquivos de onboarding',
      ],
      [
        'ACT-ONB-02',
        'Onboarding',
        'Gerar proposta de telas & planos e aprovar construcao',
        'src/components/views/onboarding/PreBuildPagesCartStep.tsx',
        'authenticatedFetch em onboarding',
        'POST /api/onboarding/cg1-proposal -> POST /api/onboarding/cg1-approve',
        'server/cg1-intent-pipeline.mjs:659,758',
        'briefInput (nome, whatsAppE164, pixKey, catalogo, objetivos)',
        'approved-brief.json + manifesto de paginas extras',
        'Debita creditos na aprovacao e dispara geracao progressiva',
        'Estorna creditos automaticamente se a geracao falhar (failure_refund)',
      ],
      [
        'ACT-ONB-03',
        'Onboarding',
        'Construcao inicial da Vitrine CG1 + Motor V4 Art Director',
        'src/components/views/onboarding/OnboardingSynthesisStage.tsx',
        'AsymptoticProgressBar + authenticatedFetch -> handleProfileUpdated em App.tsx',
        'POST /api/store-molde/generate-full -> POST /api/workspace/cg1/compile',
        'server/storefront-molde-fs.mjs:1896 + server/storefront/cg1-compiler-routes.mjs:980',
        'approvedBrief + profile + catalogProducts + extraPages',
        'storefront-cg1.json + dist-store/index.html + bucket cg-storefronts',
        'Marca onboarding.storeGenerated=true, barra sobe suavemente ate 80%+ sem re-renderizar lista, gera slug e abre Minha Loja',
        'Publicacao gera slug curto automaticamente em workspace.mjs:899 se vazio',
      ],
      [
        'ACT-PAGE-01',
        'Vitrine_Telas',
        'Gerar 1 nova tela/pagina em Minha Loja (+ Nova Tela)',
        'src/components/views/storefront/StorePagesExpansionModal.tsx + DynamicBriefQuestionsModal.tsx',
        'AsymptoticProgressBar (capPct=80) -> invalidateAndRecompileCg1 -> loadBusinessProfile',
        'POST /api/store-molde/analyze-brief (0 cr) -> POST /api/store-molde/create-page',
        'server/storefront-molde-fs.mjs:1568,1941',
        'title, slug, campaignTheme, briefAnswers, profile',
        'profile.json + storefront-molde/data/formulas-ir.json + storefront-cg1.json',
        'Adiciona pagina no IR, recompila CG1 (skipGlm=true, 0 cr extra) e atualiza Minha Loja sem PUT /api/profile redundante',
        'UI nunca trava: ticks do carregador ficam isolados em AsymptoticProgressBar React.memo',
      ],

      // Midia & Imagens (Foco Critico)
      [
        'ACT-IMG-01',
        'Midia_Imagens',
        'Subir Logo da Loja em Minha Loja ou Ajustes',
        'EditorialStoreControlView.tsx (editorial-logo-upload-btn) | SettingsView.tsx (settings-logo-upload-btn)',
        'validateAndOptimizeImageFile -> uploadStorefrontMediaDataUrl -> invalidateAndRecompileCg1',
        'POST /api/store-molde/media/upload -> PUT /api/profile -> POST /api/workspace/cg1/compile',
        'server/workspace.mjs:1989,2132 -> server/storefront-molde-fs.mjs:4126 -> cg1-compiler-routes.mjs:980',
        'Arquivo PNG/JPG/WEBP/GIF <= 15MB, dataUrl validado por magic bytes',
        'assets/generated/brand_logo.<ext> + profile.brand.logoUrl + cg-storefronts Storage',
        'Recompila CG1 (skipGlm=true), limpa cg1StateMemoryCache e dispara companygen:cg1-state-refresh',
        'media PRECISA estar na lista de exclusao em workspace.mjs:1989 e :2132 senao retorna HTTP 405!',
      ],
      [
        'ACT-IMG-02',
        'Midia_Imagens',
        'Subir foto de produto no Editor Visual / Slots pre-prontos',
        'src/components/views/storefront/Cg1StorefrontEditorView.tsx (cg1-slot-file-input)',
        'validateAndOptimizeImageFile -> uploadSlotImage em useCgStorefrontCompiler.ts',
        'POST /api/workspace/cg1/upload-slot',
        'server/storefront/cg1-compiler-routes.mjs:1065 (usa loadOrHealCg1State)',
        'placementId (slot_brand_logo | slot_home_hero | slot_prod_<sku>) + dataUrl (<=12MB)',
        'assets/generated/<slot>.<ext> + profile.catalog.products[].imageUrl + catalog.json + storefront-cg1.json',
        'Sincroniza Storage em Cloud (await uploadStorefrontFileToStorage) e recompila htmlEditor/htmlPublic',
        'Nunca retorna 404 mesmo em instancia nova do Cloud Run gracas a loadOrHealCg1State',
      ],
      [
        'ACT-IMG-03',
        'Midia_Imagens',
        'Subir foto de produto/marca fora do Editor (Preview Admin / Catalogo / Perfil)',
        'App.tsx (onUploadProductImage / onUploadBrandAsset) | Product modal em Minha Loja',
        'updateBusinessProfile -> handleProfileUpdated -> invalidateAndRecompileCg1(user.id)',
        'PUT /api/profile -> extractInlineMediaAssets -> POST /api/workspace/cg1/compile',
        'server/workspace.mjs:870 (await uploadStorefrontFileToStorage)',
        'dataUrl imagem valido convertido em arquivo /api/store-molde/<uid>/assets/...',
        'profile.json + cg_business_profile + cg-storefronts Storage + storefront-cg1.json',
        'Dispara companygen:cg1-state-refresh com stateDoc atualizado em memoria',
        'workspace.mjs:870 deve usar await no upload ao Storage (nao void) para nao perder imagem no Cloud Run',
      ],
      [
        'ACT-IMG-04',
        'Midia_Imagens',
        'Gerar imagem com IA (Capa ou Produto)',
        'Cg1StorefrontEditorView.tsx | BatchImageSearchModal.tsx',
        'generateSlotImage em useCgStorefrontCompiler.ts',
        'POST /api/workspace/cg1/generate-slot | POST /api/store-molde/generate-image',
        'cg1-compiler-routes.mjs:1045 + storefront-molde-fs.mjs:4000',
        'placementId / prompt + saldo de creditos (debita 5 a 10 cr)',
        'assets/generated/... + slotAssetUrls + Storage',
        'Recompila vitrine e atualiza saldo (companygen:credits-updated)',
        'Fallback / erro estorna creditos automaticamente via ledger',
      ],

      // Vitrine & Link Curto & ZIP
      [
        'ACT-VIT-01',
        'Vitrine_CG1',
        'Clicar em "Ver Vitrine" no painel Topbar ou Minha Loja',
        'Topbar.tsx (topbar-preview-vitrine) | EditorialStoreControlView.tsx',
        'enterPreview("preview") em App.tsx -> useCgStorefrontCompiler(true, ownerId)',
        'GET /api/workspace/cg1/state (fallback POST /api/workspace/cg1/compile skipGlm=true)',
        'cg1-compiler-routes.mjs:967 (loadOrHealCg1State)',
        'ownerId + estado inicializado (initialized=true antes de auto-compile)',
        'Le storefront-cg1.json (disco ou Storage) e monta iframe [data-testid="cg1-compiled-iframe"]',
        'Renderizacao imediata (<1s com cache/skipGlm) com botao "Abrir visualizacao rapida agora"',
        'Nunca disparar compileNow antes de cgInitialized=true; default skipGlm=true para nao travar UI',
      ],
      [
        'ACT-VIT-02',
        'Vitrine_CG1',
        'Editar textos, cores, secoes ou subpaginas no Editor Visual',
        'src/components/views/storefront/Cg1StorefrontEditorView.tsx',
        'applyDelta / compileNow em useCgStorefrontCompiler.ts',
        'POST /api/workspace/cg1/delta | POST /api/workspace/cg1/compile',
        'cg1-compiler-routes.mjs:980,1028 + cg-v4-engine.mjs + cg-html-harness.mjs',
        'delta payload ou approvedBrief + artSpec + catalogProducts + storeLogoUrl',
        'storefront-cg1.json + dist-store/index.html + Storage',
        'Renderiza <img class="brand-logo"> em v4 e harness multipagina',
        'CSS mobile em cg-v4-engine.mjs mantem overflow-x: clip e grid minmax(0,1fr)',
      ],
      [
        'ACT-VIT-03',
        'Vitrine_CG1',
        'Abrir Vitrine Publica pelo Link Curto (/l/<slug> ou /loja/<slug>)',
        'src/app/PublicStorefrontRoute.tsx (readPublicStoreRouteTarget) + CustomerStorefrontView',
        'fetch GET /api/public/store/<slug> (sem autenticacao)',
        'GET /l/<slug> -> server/index.mjs:43 + GET /api/public/store/:lookupKey',
        'server/index.mjs:41-45 + server/public-storefront-loader.mjs',
        'publicSlug normalizado (fallback para owner UUID se ?u=)',
        'Le perfil + storefront-cg1.json (ou fallback V4 instantaneo) e injeta origin em /api/store-molde/',
        'Renderiza [data-testid="public-cg1-iframe"] responsivo sem scroll lateral',
        'server/index.mjs PRECISA reescrever /l/(assets|brand)/... senao vite base ./ da 404 nos scripts JS!',
      ],
      [
        'ACT-ZIP-01',
        'Exportacao_ZIP',
        'Baixar Vitrine completa offline (.ZIP)',
        'EditorialStoreControlView.tsx (editorial-download-zip-btn) | Cg1StorefrontEditorView.tsx',
        'buildStorefrontZip em storefront-zip-builder.ts -> Blob -> <a download>',
        'GET /api/workspace/cg1/public-html + GET /api/store-molde/<uid>/assets/...',
        'cg1-compiler-routes.mjs:974 + shared/storefront-public-export.mjs (sanitizePublicStorefrontHtml)',
        'owner + profile + timeout 2500ms por imagem / 6000ms lote CG1',
        'Gera index.html sanitizado + assets/* + ABRIR-VITRINE.bat + abrir-vitrine.ps1 + vercel.json + .htaccess',
        'Revoga Blob URL somente apos 60000ms e exibe toast com quantidade de arquivos',
        'Sempre sanitizar handles de editor (.slot-actions, data-slot-action) e embutir /api/store-molde/ em assets/',
      ],

      // WhatsApp + IA Sofia + Audio/Foto
      [
        'ACT-WPP-01',
        'WhatsApp_IA',
        'Ler inbox do WhatsApp Web embutido e acionar IA automaticamente',
        'src/components/views/WhatsAppView.tsx -> useWebviewWhatsappResponder.ts',
        'window.companygenDesktop.pollWhatsAppInbox / readWhatsAppIdentity',
        'IPC companygen:whatsapp-poll-inbox -> POST /api/whatsapp/ai/simulate-or-reply',
        'desktop/main.mjs:973-974 + shared/whatsapp-webview/index.mjs + server/whatsapp/core/index.mjs:3992',
        'senderPhone, senderName (sanitiza "Meu numero:" -> Cliente), messageText/media, history',
        'cg_whatsapp_state + whatsapp-brain.json + orderCreated em cg_orders',
        'Debita 0.1 cr em producao (refund se suprimido/falhar), dispara companygen:credits-updated',
        'cleanWhatsappReply remove vazamento "Meu numero:" e regra de produto ausente impede inventar preco',
      ],
      [
        'ACT-WPP-02',
        'WhatsApp_IA',
        'Extrair e transcrever Audio (PTT) recebido no WhatsApp',
        'useWebviewWhatsappResponder.ts (quando hasAudio=true)',
        'extractWhatsAppAudio -> fallback local bridge.transcribeLocalAudio',
        'IPC companygen:whatsapp-extract-audio -> POST /api/whatsapp/ai/transcribe-audio OU IPC companygen:transcribe-local-audio',
        'shared/whatsapp-webview/index.mjs:753 + desktop/main.mjs:977 + server/whatsapp/media/transcribe-audio.mjs:321 + scripts/transcribe_audio.py',
        'audioBase64 (sempre chave audioBase64!) + mimeType; espera blob ate 6500ms',
        'Transcricao de texto injetada como [Audio do cliente]: "..."',
        'Se nuvem retornar vazio (Cloud Run nao tem Python), Electron Desktop usa faster-whisper local',
        'transcribeWhatsappAudio espera parametro audioBase64 (nao dataUrl!); scripts usam play selectors pt/en',
      ],
      [
        'ACT-WPP-03',
        'WhatsApp_IA',
        'Extrair foto enviada pelo cliente (ex: AirPods) e responder contexto real',
        'useWebviewWhatsappResponder.ts (quando hasImage=true)',
        'extractWhatsAppImage -> bridge.describeLocalImage -> simulate-or-reply',
        'IPC companygen:whatsapp-extract-image + IPC companygen:describe-local-image -> POST /api/whatsapp/ai/simulate-or-reply',
        'desktop/main.mjs:976,988 + server/whatsapp/media/transcribe-audio.mjs + server/whatsapp/core/index.mjs:2142 (callGlmVisionReply)',
        'imageBase64 / dataUrl + catalogo real da loja no prompt de visao',
        'Adiciona [Descricao visual da foto enviada] e consulta catalogo real',
        'Se produto da foto nao existir no catalogo, informa indisponibilidade e sugere itens reais',
        'REGRA DE PRODUTO AUSENTE: nunca inventar preco nem confirmar estoque de item ausente',
      ],
      [
        'ACT-WPP-04',
        'WhatsApp_IA',
        'Enviar resposta da IA de volta no WhatsApp Web / Simulador / Fluxos',
        'useWebviewWhatsappResponder.ts | WhatsAppView.tsx',
        'bridge.sendWhatsAppReply | POST /api/whatsapp/ai/brain | message-flows',
        'IPC companygen:whatsapp-send-reply -> POST /api/whatsapp/ai/refund-failed-send (se falhar envio)',
        'desktop/main.mjs:999 + server/whatsapp/core/index.mjs:3507,3646,3837',
        'chatKey, replyParts[], humanTakeover check',
        'whatsapp-brain.json + notifications queue + anti-ban log',
        'Dispara companygen:wa-typing-progress e estorna credito se webview nao conseguir enviar',
        'Respeita horario de expediente, anti-ban e pausa automatica quando humano digita',
      ],

      // Pedidos, Creditos, Configuracoes & Admin
      [
        'ACT-ORD-01',
        'Pedidos_Pix',
        'Criar pedido no checkout da Vitrine, Kanban manual ou Importacao em lote',
        'CustomerStorefrontView.tsx | OrdersKanbanView.tsx | ImportOrdersSpreadsheetModal.tsx',
        'createStoreOrder / updateOrderStatus (src/services/profile-service.ts)',
        'GET/POST/PATCH/DELETE /api/orders | POST /api/orders/import-batch | POST /api/whatsapp/purchase-confirm',
        'server/workspace.mjs:1195-1555 + server/stores/orders-store.mjs',
        'itens[], customerPhone, pixKey, totalCents inteiro, canal D1 WPP/Balcao',
        'orders.json + cg_orders + dashboard metrics',
        'Atualiza metricas do painel e estoque se ativo',
        'Valores sempre em centavos inteiros (priceCents / totalCents)',
      ],
      [
        'ACT-CRD-01',
        'Creditos_Checkout',
        'Consultar saldo, resgatar codigo e comprar pacote de creditos',
        'CheckoutPlansView.tsx | RedeemCreditCodeCard.tsx | CreditAlertCenterModal.tsx',
        'authenticatedFetch -> eventos companygen:credits-updated / insufficient-credits',
        'GET /api/checkout/plans | POST /api/checkout/order | POST /api/checkout/confirm | POST /api/credits/redeem-code',
        'server/access-and-checkout.mjs:2249-2528',
        'planId, paymentMethod, accessCode; lock concorrente com withUserCreditLock',
        'cg_credit_accounts + cg_credit_ledger + cg_kiwify_purchase_codes',
        'Atualiza saldo em tempo real na Topbar via window event',
        'Toda operacao paga em IA exige ledger atomico + refund automatico em fallback',
      ],
      [
        'ACT-SET-01',
        'Configuracoes',
        'Editar dados da loja, Pix, entrega, preferencias Desktop e Backup 3-2-1',
        'src/components/views/settings/SettingsView.tsx',
        'updateBusinessProfile -> handleProfileUpdated -> invalidateAndRecompileCg1',
        'PUT /api/profile | GET /api/workspace/backup-export | POST /api/workspace/backup-restore',
        'server/workspace.mjs (profileHandler, backupExportHandler, backupRestoreHandler)',
        'cleanName >= 2, phoneE164 valido, pixCheck.valid, logoUrl opcional',
        'profile.json + cg_business_profile + snapshot .zip/.json',
        'Recompila vitrine quando dados da loja/Pix/logo mudam',
        'scrubber PII remove tokens/JWT/chaves antes de copiar diagnostico de suporte',
      ],
      [
        'ACT-ADM-01',
        'Admin_Telemetria',
        'Inspecionar usuarios 360, ajustar creditos, banners, flags e logs de crash',
        'src/components/views/admin/AdminConsoleView.tsx | AdminUser360Drawer.tsx',
        'authenticatedFetch + suporte read-only (companygen:support-readonly-changed)',
        'GET /api/admin/overview | GET /api/admin/users/:id/support-snapshot | POST /api/admin/users/credits | GET /api/admin/logs/crashes',
        'server/admin-console.mjs:757-2140 + server/access-and-checkout.mjs',
        'Admin allowlist verificada no servidor',
        'cg_admin_registry + cg_admin_audit_log + cg_support_tickets + cg_qr_campaigns',
        'Registra auditoria de toda acao administrativa',
        'Nunca expor chaves admin no cliente; crash telemetry sanitizada',
      ],
      [
        'ACT-INFRA-01',
        'Desktop_Electron',
        'Boot do servidor, empacotamento Cloud Run e instalador Electron',
        'desktop/main.mjs + desktop/preload.cjs + server/index.mjs + Dockerfile',
        'window.companygenDesktop (contextBridge)',
        'GET /api/health | GET /api/ready | GET /api/desktop/webview-scripts | GET /api/desktop/release-policy',
        'desktop/main.mjs + server/index.mjs + server/workspace.mjs:2339',
        'Cloud Run usa Dockerfile (node:22-slim, PORT 8080, persistence=cloud); Desktop aponta para companygen-app.web.app',
        'WebView WhatsApp Web persistente + autoUpdater + bandeja do sistema',
        'Injeta script assinado (webview-scripts-signer.mjs) no webview do WhatsApp',
        'Alteracoes em desktop/main.mjs ou preload.cjs exigem reiniciar Electron do repo ou rebuildar dist:win-all',
      ],
      [
        'ACT-INFRA-02',
        'Desktop_Electron',
        'Baixar instalador Windows Universal (x64, x86 32-bit, ARM64) na Landing ou via CMD',
        'src/components/auth/AuthFlowView.tsx (landing-windows-download-box)',
        'Links diretos <a download> + navigator.clipboard.writeText(windowsCmdInstallCommand)',
        'GET /api/desktop/download?os=win|win64|win32|win-arm64 | GET /api/desktop/install.cmd | GET /api/desktop/install.ps1',
        'server/admin-console.mjs:595 -> server/workspace.mjs:2213 -> GCS gs://companygen-releases',
        'Instalador NSIS dual-arch (x64 + ia32) v1.1.0 + comando curl.exe nativo Win 10/11 + fallback PowerShell Win 7/8',
        'gs://companygen-releases/CompanyGen-Setup-1.1.0.exe (leitura publica HTTPS) + latest.yml',
        'Entrega .exe local se presente em release/ ou redireciona 302 para bucket GCS em producao Cloud Run',
        '.gcloudignore exclui release/ do container; portanto GCS gs://companygen-releases deve sempre ter o .exe mais recente e workspace.mjs:2213 deve liberar /api/desktop/install.*',
      ],
    ],
  },
  {
    name: 'Rotas_API',
    headers: [
      'Metodo',
      'Rota_HTTP',
      'Autenticacao',
      'Arquivo_Handler',
      'Linha_Ref',
      'Dominio',
      'Resumo_Funcional',
    ],
    rows: [
      ['GET', '/api/health', 'Publico', 'server/workspace.mjs', 2339, 'Infra', 'Health check + modo persistence (cloud|local)'],
      ['GET', '/api/ready', 'Publico', 'server/workspace.mjs', 2348, 'Infra', 'Prontidao storage + Supabase config'],
      ['GET', '/l/:slug e /loja/:slug', 'Publico', 'server/index.mjs', 43, 'Vitrine_CG1', 'Serve SPA + reescreve /l/(assets|brand)/ para dist/ raiz'],
      ['GET', '/api/public/store/:lookupKey', 'Publico', 'server/workspace.mjs + public-storefront-loader.mjs', 2146, 'Vitrine_CG1', 'Carrega loja publicada por slug ou ownerId + cg1PublicHtml'],
      ['GET', '/api/store-molde/:ownerId/*', 'Publico', 'server/workspace.mjs', 1986, 'Midia_Imagens', 'Serve imagens/assets salvos em disco ou bucket cg-storefronts'],
      ['POST', '/api/access/showcase-status', 'Publico', 'server/access-and-checkout.mjs', 1270, 'Autenticacao', 'Status do modo sandbox'],
      ['POST', '/api/access/guest-start', 'Publico', 'server/access-and-checkout.mjs', 1280, 'Autenticacao', 'Cria sessao convidado com creditos iniciais'],
      ['POST', '/api/access/local-showcase-login', 'Publico', 'server/access-and-checkout.mjs', 1456, 'Autenticacao', 'Login rapido showcase (ex: AI10-TECH-APEX)'],
      ['POST', '/api/access/validate', 'Publico', 'server/access-and-checkout.mjs', 1541, 'Autenticacao', 'Valida codigo de acesso'],
      ['POST', '/api/access/redeem', 'Bearer', 'server/access-and-checkout.mjs', 2058, 'Autenticacao', 'Resgata codigo de acesso na conta logada'],
      ['POST', '/api/access/claim-email', 'Bearer', 'server/access-and-checkout.mjs', 1698, 'Autenticacao', 'Migra workspace guest para conta Supabase com email'],
      ['GET', '/api/checkout/plans', 'Publico/Bearer', 'server/access-and-checkout.mjs', 2249, 'Creditos_Checkout', 'Lista planos e pacotes de creditos'],
      ['GET', '/api/credits/balance', 'Bearer', 'server/access-and-checkout.mjs', 2259, 'Creditos_Checkout', 'Retorna saldo atual e historico do ledger'],
      ['POST', '/api/credits/redeem-code', 'Bearer', 'server/access-and-checkout.mjs', 2326, 'Creditos_Checkout', 'Resgata cupom/codigo de recarga'],
      ['POST', '/api/checkout/order', 'Bearer', 'server/access-and-checkout.mjs', 2486, 'Creditos_Checkout', 'Cria pedido de compra de creditos'],
      ['POST', '/api/checkout/confirm', 'Bearer', 'server/access-and-checkout.mjs', 2527, 'Creditos_Checkout', 'Confirma pagamento e credita saldo'],
      ['GET/PUT', '/api/profile', 'Bearer', 'server/workspace.mjs', 2504, 'Configuracoes', 'Le/salva BusinessProfile + extrai inline dataUrl para Storage'],
      ['POST', '/api/account/delete', 'Bearer', 'server/workspace.mjs', 2479, 'Autenticacao', 'Exclusao definitiva da conta'],
      ['GET/POST', '/api/workspace/backup-export | backup-restore', 'Bearer', 'server/workspace.mjs', 2502, 'Configuracoes', 'Exporta e restaura backup completo 3-2-1 com SHA256'],
      ['GET/POST/PATCH/DELETE', '/api/orders | /import-batch | /ai-modify', 'Bearer', 'server/workspace.mjs', 2507, 'Pedidos_Pix', 'Gestao e importacao de pedidos + integracao dashboard'],
      ['GET', '/api/dashboard', 'Bearer', 'server/workspace.mjs', 2510, 'Pedidos_Pix', 'Metricas consolidadas de vendas'],
      ['POST', '/api/instagram/analyze', 'Bearer', 'server/workspace.mjs', 2512, 'Onboarding', 'Extrai contexto publico do perfil @Instagram'],
      ['POST', '/api/store-molde/analyze-brief', 'Bearer', 'server/storefront-molde-fs.mjs', 1568, 'Onboarding', 'Analisa catalogo + loja e gera perguntas especificas MECE'],
      ['POST', '/api/store-molde/onboarding-assist', 'Bearer', 'server/storefront-molde-fs.mjs', 1839, 'Onboarding', 'Organiza texto livre em SKUs estruturados'],
      ['POST', '/api/onboarding/cg1-proposal | cg1-approve', 'Bearer', 'server/cg1-intent-pipeline.mjs', 659, 'Onboarding', 'Compila intencao em plano de telas e aprova construcao'],
      ['POST', '/api/store-molde/generate-full', 'Bearer', 'server/storefront-molde-fs.mjs', 1896, 'Vitrine_CG1', 'Geracao completa inicial da loja + subpaginas'],
      ['POST', '/api/store-molde/media/upload | /upload-asset', 'Bearer', 'server/storefront-molde-fs.mjs + workspace.mjs', 4126, 'Midia_Imagens', 'Upload gratis de logo/fotos com persistencia local + Storage'],
      ['POST', '/api/store-molde/generate-image', 'Bearer', 'server/storefront-molde-fs.mjs', 4000, 'Midia_Imagens', 'Geracao de imagem IA (hero/produto)'],
      ['GET', '/api/workspace/cg1/state', 'Bearer', 'server/storefront/cg1-compiler-routes.mjs', 967, 'Vitrine_CG1', 'Retorna HTML editor, HTML publico, slots e paginas (auto-heal)'],
      ['GET', '/api/workspace/cg1/public-html', 'Bearer', 'server/storefront/cg1-compiler-routes.mjs', 974, 'Exportacao_ZIP', 'Retorna htmlPublic sanitizado para link e .ZIP'],
      ['POST', '/api/workspace/cg1/compile', 'Bearer', 'server/storefront/cg1-compiler-routes.mjs', 980, 'Vitrine_CG1', 'Compila motor V4 / harness e salva disco + Storage'],
      ['POST', '/api/workspace/cg1/delta', 'Bearer', 'server/storefront/cg1-compiler-routes.mjs', 1028, 'Vitrine_CG1', 'Aplica edicoes visuais/estruturais em CG1'],
      ['POST', '/api/workspace/cg1/generate-slot', 'Bearer', 'server/storefront/cg1-compiler-routes.mjs', 1045, 'Midia_Imagens', 'Gera imagem IA direto para um slot CG1'],
      ['POST', '/api/workspace/cg1/upload-slot', 'Bearer', 'server/storefront/cg1-compiler-routes.mjs', 1065, 'Midia_Imagens', 'Upload para slot_brand_logo / slot_home_hero / slot_prod_* + recompila'],
      ['POST', '/api/ai/spreadsheet/transform-catalog | catalog-orders', 'Bearer', 'server/ai-spreadsheet-engine.mjs', 918, 'Catalogo_Planilhas', 'Transforma planilhas sujas de fornecedor e classifica D1 WPP vs Balcao'],
      ['GET/POST', '/api/workspace/catalog/state | ingest | enrich-batch | undo', 'Bearer', 'server/catalog-batch-enricher.mjs', 294, 'Catalogo_Planilhas', 'Ingestao incremental de multiplas planilhas + resolucao de conflitos'],
      ['POST', '/api/whatsapp/ai/simulate-or-reply | classify-and-draft', 'Bearer', 'server/whatsapp/core/index.mjs', 3992, 'WhatsApp_IA', 'Cerebro principal da Sofia (texto, transcricao audio, visao produto ausente, pedido D1)'],
      ['POST', '/api/whatsapp/ai/transcribe-audio', 'Bearer', 'server/whatsapp/core/index.mjs', 3887, 'WhatsApp_IA', 'STT de nota de voz via provider externo ou Python local'],
      ['GET/PUT/POST', '/api/whatsapp/ai/brain | runtime | templates | message-flows', 'Bearer', 'server/whatsapp/core/index.mjs', 3417, 'WhatsApp_IA', 'Configura personalidade, autonomia, horarios e fluxos de resposta'],
      ['POST', '/api/whatsapp/ai/refund-failed-send', 'Bearer', 'server/whatsapp/core/index.mjs', 3837, 'WhatsApp_IA', 'Estorna credito caso entrega no WebView falhe'],
      ['GET/POST', '/api/whatsapp/events | ack | purchase-confirm', 'Bearer', 'server/whatsapp/core/index.mjs', 3364, 'WhatsApp_IA', 'Fila de notificacoes humanas e confirmacao D1'],
      ['GET', '/api/desktop/webview-scripts | release-policy | download', 'Publico', 'server/workspace.mjs + admin-console.mjs', 2201, 'Desktop_Electron', 'Script assinado WhatsApp WebView, release policy e download .exe multi-Windows (x64/x86/ARM64)'],
      ['GET', '/api/desktop/install.cmd | install.ps1', 'Publico', 'server/workspace.mjs + admin-console.mjs', 2213, 'Desktop_Electron', 'Instalador 1-linha CMD (curl + fallback PowerShell) para Windows 7/8/10/11'],
      ['POST', '/api/telemetry/crash | session-event', 'Bearer/Publico', 'server/workspace.mjs', 2231, 'Admin_Telemetria', 'Telemetria sanitizada de erros de renderer/runtime'],
      ['GET/POST/PUT', '/api/admin/*', 'Admin', 'server/admin-console.mjs', 757, 'Admin_Telemetria', 'Overview, suporte 360, ledger manual, bans, QR campaigns, crashes'],
    ],
  },
  {
    name: 'UI_Telas_e_Hooks',
    headers: [
      'ID_Modulo',
      'Tipo',
      'Caminho_Arquivo',
      'Responsabilidade_Principal',
      'APIs_Consumidas',
      'Eventos_e_Bridges',
    ],
    rows: [
      ['UI-APP-SHELL', 'Orquestrador', 'src/app/App.tsx', 'Sessao auth, onboarding stage vs painel, tabs, preview overlay e sidebar/topbar', '/api/profile, /api/credits/balance, /api/admin/status', 'Escuta cg1:state-refresh, credits-updated, open-checkout, open-access, theme-change'],
      ['UI-PUBLIC-ROUTE', 'Rota Publica', 'src/app/PublicStorefrontRoute.tsx', 'Le ?view=store, ?loja= ou /l/<slug> e renderiza iframe public-cg1-iframe', 'GET /api/public/store/:lookupKey', 'Qualifica URLs /api/store-molde/ com window.location.origin'],
      ['UI-ONB-WIZARD', 'Onboarding', 'src/components/views/onboarding/OnboardingIgnitionView.tsx', '5 etapas diagnosticas interativas, planilha e envio para proposta/construcao', '/api/store-molde/analyze-brief, /api/onboarding/cg1-proposal, /generate-full', 'Submete logo, fachada, WhatsApp e top 5 produtos'],
      ['UI-MINHA-LOJA', 'Painel Principal', 'src/components/views/storefront/EditorialStoreControlView.tsx', 'Controle editorial: Logo, nome, catalogo, link curto, Ver Vitrine e Download .ZIP', '/api/store-molde/media/upload, /api/profile, /api/workspace/cg1/compile', 'Chama invalidateAndRecompileCg1 ao subir logo'],
      ['UI-VITRINE-VIEW', 'Preview/Sacola', 'src/components/views/storefront/CustomerStorefrontView.tsx', 'Exibe iframe cg1-compiled-iframe, link /l/<slug>, sacola e envio WhatsApp', '/api/workspace/cg1/state, /api/orders', 'Aguarda initialized antes de compileNow(true); fallback rapido'],
      ['UI-CG1-EDITOR', 'Editor Visual', 'src/components/views/storefront/Cg1StorefrontEditorView.tsx', 'Edicao ao vivo de secoes, slots de foto, geracao IA e exportacao .ZIP', '/api/workspace/cg1/delta, /upload-slot, /generate-slot, /compile', 'Usa validateAndOptimizeImageFile no upload de slot'],
      ['UI-WPP-VIEW', 'Atendimento WPP', 'src/components/views/WhatsAppView.tsx', 'WebView WhatsApp, Cerebro IA, Fluxos, Anti-ban e Simulador', '/api/whatsapp/ai/brain, /message-flows, /simulate-or-reply', 'Consome runtimeStatus e fila de eventos humanos'],
      ['UI-SETTINGS', 'Configuracoes', 'src/components/views/settings/SettingsView.tsx', 'BentoHero loja, Pix, Logotipo da Loja, Desktop prefs, Backup 3-2-1 e Delete', '/api/profile, /api/store-molde/media/upload, /api/workspace/backup-*', 'Chama invalidateAndRecompileCg1 ao alterar logo'],
      ['UI-CHECKOUT', 'Pagamentos', 'src/components/views/checkout/CheckoutPlansView.tsx', 'Planos de creditos, simulador de duracao e confirmacao de compra', '/api/checkout/plans, /order, /confirm', 'Emite companygen:credits-updated'],
      ['UI-ORDERS', 'Pedidos', 'src/components/views/orders/OrdersKanbanView.tsx', 'Kanban, venda manual e importacao/exportacao planilha D1 vs Balcao', '/api/orders, /api/orders/import-batch, /api/ai/spreadsheet/catalog-orders', 'Recarrega metricas e pedidos'],
      ['UI-ADMIN', 'Admin', 'src/components/views/admin/AdminConsoleView.tsx', 'Console 360 de usuarios, tickets, crashes, convites e campanhas QR', '/api/admin/*', 'Ativa support-readonly-changed'],
      ['HOOK-CG1', 'Hook Estado', 'src/hooks/useCgStorefrontCompiler.ts', 'Cache em memoria cg1StateMemoryCache, refreshState, compileNow e invalidateAndRecompileCg1', '/api/workspace/cg1/state, /compile, /delta, /upload-slot, /generate-slot', 'Escuta e emite companygen:cg1-state-refresh'],
      ['HOOK-WPP', 'Hook Background', 'src/hooks/useWebviewWhatsappResponder.ts', 'Loop de polling no WebView, extracao audio/imagem + STT local + envio reply', 'IPC desktop + /api/whatsapp/ai/transcribe-audio, /simulate-or-reply', 'Emite wa-runtime-update, credits-updated, insufficient-credits'],
      ['SVC-PROFILE', 'Service', 'src/services/profile-service.ts', 'Load/Update do BusinessProfile, orders, dashboard e transformacao de planilha', '/api/profile, /api/orders, /api/dashboard, /api/ai/spreadsheet/*', 'Propaga ProfileSnapshot atualizado para App.tsx'],
      ['SVC-ZIP', 'Exportador', 'src/components/views/storefront/storefront-zip-builder.ts', 'Monta .ZIP offline com html sanitizado, assets embutidos e ABRIR-VITRINE.bat/.ps1', '/api/workspace/cg1/public-html, /api/store-molde/*', 'Timeout 2.5s/img e 6s/lote para nunca travar download'],
      ['SVC-IMG-OPT', 'Otimizador', 'src/utils/imageOptimize.ts', 'Valida magic bytes (PNG/JPG/WEBP/GIF), redimensiona canvas e gera dataUrl leve', 'Somente client-side browser', 'Bloqueia arquivos corrompidos ou > 15MB antes do upload'],
    ],
  },
  {
    name: 'Eventos_e_IPC',
    headers: [
      'Canal_ou_Evento',
      'Camada',
      'Emissor',
      'Receptor',
      'Propriedades_Payload',
      'Comportamento_Esperado',
    ],
    rows: [
      ['companygen:cg1-state-refresh', 'DOM CustomEvent', 'App.tsx, useCgStorefrontCompiler.ts', 'useCgStorefrontCompiler.ts (L116)', '{ ownerId?, stateDoc? }', 'Atualiza stateDoc em cache/estado ou refaz GET /api/workspace/cg1/state'],
      ['companygen:profile-updated-remote', 'DOM CustomEvent', 'useCgStorefrontCompiler.ts (L221)', 'App.tsx (L1036)', 'profile (objeto parcial)', 'Sincroniza alteracoes feitas no servidor (ex: logo/foto via upload-slot) no estado React'],
      ['companygen:credits-updated', 'DOM CustomEvent', 'supabase-client.ts, useWebviewWhatsappResponder.ts', 'App.tsx (L810), useWebviewWhatsappResponder.ts', '{ balance: number }', 'Atualiza saldo na Topbar sem precisar dar F5'],
      ['companygen:insufficient-credits', 'DOM CustomEvent', 'supabase-client.ts, useWebviewWhatsappResponder.ts', 'App.tsx (L811)', 'payload 402', 'Abre alerta de recarga de creditos'],
      ['companygen:local-showcase-auth', 'DOM CustomEvent', 'supabase-client.ts (save/clear)', 'App.tsx (L244)', 'LocalShowcaseSession | null', 'Entra ou sai da sessao showcase/guest imediatamente'],
      ['companygen:open-checkout | open-access', 'DOM CustomEvent', 'App.tsx (openCheckoutRoute)', 'App.tsx (L211-212)', 'void', 'Alterna rota para checkout de creditos ou codigo de acesso'],
      ['companygen:theme-change | low-spec-change', 'DOM CustomEvent', 'themeLogos.ts, performance-mode.ts', 'App.tsx (L183, L540)', '{ pref, enabled } | void', 'Alterna tema claro/escuro e modo hardware leve'],
      ['companygen:wa-runtime-update | wa-resume-ai', 'DOM CustomEvent', 'useWebviewWhatsappResponder.ts, useHighSaturationNotifications.ts', 'WhatsAppView.tsx, useWebviewWhatsappResponder.ts', 'runtimeStatus | chatKey', 'Atualiza status de conexao WhatsApp e retoma IA apos handoff'],
      ['companygen:whatsapp-identity | poll-inbox', 'Electron IPC invoke', 'useWebviewWhatsappResponder.ts', 'desktop/main.mjs:973-974', 'void -> { phone, unreadChats[] }', 'Le numero conectado e mensagens nao lidas no WebView WhatsApp'],
      ['companygen:whatsapp-extract-audio | extract-image', 'Electron IPC invoke', 'useWebviewWhatsappResponder.ts', 'desktop/main.mjs:975-976', '{ chatKey, messageHint }', 'Extrai blob de audio PTT ou imagem em base64 do DOM do WhatsApp Web'],
      ['companygen:transcribe-local-audio', 'Electron IPC invoke', 'useWebviewWhatsappResponder.ts (bridge.transcribeLocalAudio)', 'desktop/main.mjs:977 -> server/whatsapp/media/transcribe-audio.mjs', '{ audioBase64, mimeType, durationSeconds }', 'Transcreve nota de voz localmente via Python faster-whisper mesmo conectado ao Cloud Run'],
      ['companygen:describe-local-image', 'Electron IPC invoke', 'useWebviewWhatsappResponder.ts (bridge.describeLocalImage)', 'desktop/main.mjs:988 -> server/whatsapp/media/transcribe-audio.mjs', '{ dataUrl, mimeType }', 'Analisa foto enviada no WhatsApp localmente antes de chamar simulate-or-reply'],
      ['companygen:whatsapp-send-reply | repair | logout', 'Electron IPC invoke', 'WhatsAppView.tsx, useWebviewWhatsappResponder.ts', 'desktop/main.mjs:999-1001', '{ chatKey, text, mediaItems }', 'Digita e envia bolhas no WhatsApp Web com simulacao humana ou repara/desloga sessao'],
      ['companygen:wa-typing-progress | wa-manual-human-reply', 'Electron IPC push', 'desktop/main.mjs:267,571', 'desktop/preload.cjs -> renderer', '{ navigateTab?, progress } | outcome', 'Reporta digitacao manual do lojista (pausa bot) ou troca de aba'],
      ['companygen:notify-desktop | set-tray-status | show-window', 'Electron IPC invoke', 'useHighSaturationNotifications.ts, App.tsx', 'desktop/main.mjs:1002-1027', '{ title, body, tab }', 'Notificacao nativa Windows e icone da bandeja'],
    ],
  },
  {
    name: 'Dados_e_Persistencia',
    headers: [
      'Entidade_Recurso',
      'Arquivo_Local_Workspace',
      'Tabela_Supabase_REST',
      'Objeto_Bucket_cg_storefronts',
      'Campos_Chave',
      'Escritores_Principais',
      'Leitores_Principais',
    ],
    rows: [
      ['Perfil da Loja & Catalogo', 'workspaces/<uid>/profile.json', '/rest/v1/cg_business_profile', 'N/A (assets extraidos vao pro bucket)', 'business, brand.logoUrl, whatsapp, payment.pixKey, catalog.products[], publishedStore.publicSlug', 'server/workspace.mjs (saveWorkspace)', 'App.tsx, PublicStorefrontRoute, AI Sofia, CG1'],
      ['Catalogo JSON Auxiliar', 'workspaces/<uid>/catalog.json', 'espelhado via cg_workspace_state', 'N/A', 'products[] com sku, name, priceCents, imageUrl, approvedAsset', 'catalog-batch-enricher.mjs, cg1-compiler-routes.mjs', 'cg1-compiler-routes.mjs, PublicStorefrontLoader'],
      ['Vitrine Compilada CG1', 'workspaces/<uid>/storefront-cg1.json + dist-store/index.html', '/rest/v1/cg_workspace_state', '<uid>/storefront-cg1.json e <uid>/dist-store/index.html', 'htmlEditor, htmlPublic, artSpec, pages[], slotAssetUrls{}', 'server/storefront/cg1-compiler-routes.mjs', 'useCgStorefrontCompiler, PublicStorefrontLoader, ZIP builder'],
      ['Midias & Logos Enviadas', 'workspaces/<uid>/assets/generated/*', 'URL gravada em profile.json', '<uid>/assets/generated/<slot>.<ext>', 'PNG/JPG/WEBP/GIF servidos via /api/store-molde/<uid>/assets/...', 'storefront-molde-fs.mjs:4126, cg1-compiler-routes.mjs:1065, workspace.mjs:870', 'Vitrine iframe, Minha Loja, ZIP builder'],
      ['Estado WhatsApp & Cerebro IA', 'workspaces/<uid>/whatsapp-brain.json + runtime', '/rest/v1/cg_whatsapp_state', 'N/A', 'autonomyMode, tone, hours, templates, messageFlows, handoffQueue', 'server/whatsapp/core/index.mjs', 'WhatsAppView.tsx, useWebviewWhatsappResponder.ts'],
      ['Pedidos & Vendas', 'workspaces/<uid>/orders.json', '/rest/v1/cg_orders', 'N/A', 'items[], totalCents, channel (wpp_d1|balcao), status, pixConfirmed', 'server/workspace.mjs, orders-store.mjs, whatsapp/core/handle-whatsapp-ai-routes.mjs', 'OrdersKanbanView, dashboardHandler'],
      ['Creditos & Extrato', 'workspaces/<uid>/credits_ledger.json', '/rest/v1/cg_credit_accounts + cg_credit_ledger + /rest/v1/rpc', 'N/A', 'balance_after, delta, operation_type, reference_id (idempotente)', 'server/access-and-checkout.mjs', 'Topbar, CheckoutPlansView, billing middlewares'],
      ['Codigos de Acesso & Kiwify', 'workspaces/_shared_access_codes.json', '/rest/v1/cg_access_codes + cg_kiwify_purchase_codes + kiwify_webhooks', 'N/A', 'code_hash, credits, status, max_redemptions', 'server/access-and-checkout.mjs, admin-console.mjs', 'AccessCodeView, AuthFlowView'],
      ['Metricas, Suporte & Admin', 'arquivos admin locais', 'cg_store_metrics, cg_support_tickets, cg_onboarding_feedback, cg_qr_campaigns, cg_admin_registry, cg_admin_audit_log', 'N/A', 'visitas, cliques WhatsApp, tickets, flags globais, banimentos', 'support-and-qr.mjs, admin-console.mjs, workspace.mjs', 'AdminConsoleView, EditorialStoreControlView'],
    ],
  },
  {
    name: 'Grafo_Dependencias_Bugs',
    headers: [
      'ID_Regra',
      'Quando_Alterar_ou_Testar',
      'Enderecos_Acoplados_Obrigatorios',
      'Por_Que_Sao_Dependentes',
      'Sintoma_Se_Esquecer_Uma_Ponta',
      'Teste_ou_Comando_Verificador',
    ],
    rows: [
      ['INV-01', 'Qualquer rota nova sob /api/store-molde/...', 'server/storefront-molde-fs.mjs + server/workspace.mjs (L1989 e L2121-2135)', 'workspace.mjs intercepta GET /api/store-molde/<uid>/<rel> antes do router storefront-molde-fs', 'POST retorna HTTP 405 Metodo indisponivel e upload de imagem cai para base64 ou falha', 'Teste ao vivo verificando HTTP 200 em /api/store-molde/media/upload'],
      ['INV-02', 'Upload de logo, foto hero ou produto em qualquer tela', 'EditorialStoreControlView.tsx / SettingsView.tsx / App.tsx -> useCgStorefrontCompiler (invalidateAndRecompileCg1) -> cg1-compiler-routes.mjs', 'A vitrine renderiza HTML pre-compilado em storefront-cg1.json e cache cg1StateMemoryCache', 'Foto aparece no admin/card mas nao aparece ao clicar em Ver Vitrine ou no .ZIP', 'verify_all_fixes.mjs + wpp-vitrine-fixes.test.mjs'],
      ['INV-03', 'Renderizacao de cabecalho/logo da vitrine', 'server/storefront/cg-v4-engine.mjs (L889) E server/storefront/cg-html-harness.mjs (L224) + cg1-compiler-routes.mjs (L470,496,527)', 'Lojas com subpaginas extra podem usar harness multipagina em vez de somente V4 engine', 'Logo aparece em loja simples e some em loja multipagina como Apex Bancada Pro', 'Contar img.brand-logo >= 1 dentro do iframe da vitrine'],
      ['INV-04', 'Persistencia de imagens/arquivos em Cloud Run', 'server/workspace.mjs (L870), storefront-molde-fs.mjs (L4150), cg1-compiler-routes.mjs', 'Cloud Run tem disco efemero: gravar so local ou usar void upload perde o asset entre replicas/restarts', 'Imagem funciona logo apos subir e quebra com 404 minutos depois em producao', 'Sempre usar await uploadStorefrontFileToStorage(...) antes de responder HTTP 200'],
      ['INV-05', 'Abertura rapida do botao "Ver Vitrine"', 'src/hooks/useCgStorefrontCompiler.ts + CustomerStorefrontView.tsx + Cg1StorefrontEditorView.tsx', 'Chamar compileNow(false) na montagem dispara chamada lenta ao GLM antes de checar se stateDoc ja existe', 'Tela fica travada carregando ao clicar em Ver Vitrine', 'architecture-invariants.test.mjs + Playwright < 2s'],
      ['INV-06', 'Rota curta publica /l/<slug> ou /loja/<slug>', 'src/app/PublicStorefrontRoute.tsx + server/index.mjs (L43-45) + server/workspace.mjs (L899)', 'Vite compila com base ./ (Electron); em subpath /l/<slug> os scripts relativos viram /l/assets/...', 'Tela branca 404 nos arquivos JS/CSS ao abrir link curto no navegador ou celular', 'Smoke check HTTP 200 em /l/exemplo-loja e /l/assets/*.js'],
      ['INV-07', 'Trava mobile (scroll horizontal) e cabecalho', 'server/storefront/cg-v4-engine.mjs + prompts/cg1/v4-art-director.md', 'Titulos longos, wordmarks > 8 chars ou grids sem minmax(0,1fr) estouram 390px', 'Pagina desliza para o lado direito no celular e parece desalinhada', 'Playwright mobile 390x844 exigindo scrollWidth <= clientWidth'],
      ['INV-08', 'Exportacao offline .ZIP com imagens e scripts', 'src/components/views/storefront/storefront-zip-builder.ts + shared/storefront-public-export.mjs', 'URLs /api/store-molde/... nao existem fora do servidor se o cliente abrir o .ZIP offline', 'Imagens quebradas no .ZIP ou botao trava esperando URL externa lenta', 'zip-public-cleanliness.test.mjs + architecture-invariants.test.mjs'],
      ['INV-09', 'Audio PTT WhatsApp no Desktop conectado na nuvem', 'desktop/main.mjs (L977) + desktop/preload.cjs + useWebviewWhatsappResponder.ts + server/whatsapp/media/transcribe-audio.mjs (L321)', 'Cloud Run (node:22-slim) nao possui Python/faster-whisper; Electron local possui; param obrigatorio e audioBase64', 'Bot responde "Nao consegui ouvir seu audio agora" ou retorna empty_or_corrupt_audio', 'Teste WAV real local em faster-whisper + wpp-vitrine-fixes.test.mjs'],
      ['INV-10', 'Foto/produto inexistente e "Meu numero:" no WhatsApp', 'server/whatsapp/core/index.mjs (cleanWhatsappReply L1089, callGlmVisionReply L2142, simulate-or-reply L4032)', 'Auto-conversa no WhatsApp Web envia senderName="Meu numero:" e LLM sem regra inventa preco de item da foto', 'Bot responde "Ola, Meu numero:!" ou inventa preco para AirPods que nao estao no catalogo', 'eval:ai (4/4) + wpp-vitrine-fixes.test.mjs + simulacao live AirPods'],
      ['INV-11', 'Contrato anti-mock e Faxina Onboarding', 'src/components/views/onboarding/* + tests/onboarding-phase1.test.mjs', 'Onboarding nunca pode usar nomes/textos fixos legados ("Sofia", buildNeutralFallbackV9Document)', 'Falha imediata no gate automatizado Fase 1', 'node --test tests/onboarding-phase1.test.mjs'],
      ['INV-12', 'Seguranca e idempotencia de creditos IA', 'server/access-and-checkout.mjs + routes de IA em workspace.mjs / whatsapp/core/handle-whatsapp-ai-routes.mjs', 'Toda chamada paga precisa de lock por usuario e reference_id unico com refund em fallback', 'Cobranca duplicada ou consumo de credito quando IA falha', 'eval:ai + server/access-and-checkout.mjs credit lock'],
      ['INV-13', 'Distribuicao Desktop Windows na nuvem e via CMD', 'src/components/auth/AuthFlowView.tsx + server/admin-console.mjs + server/workspace.mjs:2213 + gs://companygen-releases', '.gcloudignore exclui release/ da imagem Docker; sem bucket GCS o download 302 cai em 404 e sem liberar install.cmd/ps1 em workspace.mjs:2213 retorna 401', 'Botao Baixar Windows ou comando CMD falha com 404/401 em producao Cloud Run', 'Smoke test HTTP 302 para storage.googleapis.com e HTTP 200 em /api/desktop/install.cmd'],
      ['INV-14', 'Midia WhatsApp em fluxos, respostas rapidas e cascata', 'shared/whatsapp-webview/index.mjs + shared/sofia/debounce-accumulator.mjs + server/whatsapp/media/transcribe-audio.mjs + server/whatsapp/core/index.mjs:656 + desktop/main.mjs:316 + BentoGrid Fluxos', 'OGG/Opus tem codecs=opus no header dataURL; WebView usa WebAudio/Audio sem DOM <audio>; rajada em cascata sobrescrevia meta; isValidProductMediaUrl e resolveSafeMediaUrl precisam aceitar /api/store-molde/', 'Audio responde erro, fotos do catalogo nao vao com fluxos ou rajada em cascata perde foto/flag de audio', 'node --test tests/e2e/whatsapp-50-capabilities.test.mjs (50/50)'],
      ['INV-15', 'Estabilidade do segredo HMAC de sessao local/showcase', 'server/access-and-checkout.mjs:80 + server/lib/glm-client.mjs:25', 'glm-client hidrata process.env.GLM_API_KEY tardiamente do .env e re-hashear mudava a assinatura no meio do processo', 'Requisicoes passam a retornar 401 Sessao expirada apos primeira chamada ao cérebro/IA', 'tests/e2e/whatsapp-50-capabilities.test.mjs [WPP-21..24]'],
      ['INV-16', 'Carregador suave ate 80% sem travar UI ao gerar tela', 'src/components/ui/AsymptoticProgressBar.tsx + OnboardingIgnitionView.tsx + OnboardingSynthesisStage.tsx + StorePagesExpansionModal.tsx + DynamicBriefQuestionsModal.tsx + EditorialStoreControlView.tsx', 'Ticks de progresso no pai re-renderizavam arvores pesadas e ceiling=base+14 travava barra em 48%; create-page ja grava profile.json nao precisando de PUT /api/profile redundante', 'App trava ao gerar tela, barra estanca antes de 80% ou dispara compilacao dupla sem necessidade', 'tests/e2e/screen-generation-loader-80.test.mjs (0 cr GLM)'],
    ],
  },
];

async function main() {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  const outPath = path.join(repoRoot, 'companygen-ontologia-relacoes.xlsx');
  const buf = await buildStyledXlsx(SHEETS);
  await fs.writeFile(outPath, buf);

  // Valida leitura redonda pelo proprio parser universal do CompanyGen
  const parsed = await parseUniversalSpreadsheet(buf, 'companygen-ontologia-relacoes.xlsx');

  console.log(
    JSON.stringify(
      {
        ok: true,
        outputPath: outPath,
        bytes: buf.length,
        sheetCount: parsed.sheets.length,
        sheets: parsed.sheets.map((s) => ({
          name: s.name,
          rows: s.rows.length,
          cols: s.headers.length,
        })),
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
