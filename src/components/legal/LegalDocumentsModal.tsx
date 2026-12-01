import * as React from 'react';
import { FileText, Scale, ShieldCheck, BookOpen } from 'lucide-react';
import { ModalContainer } from '@/components/ui';

export type LegalTabId = 'privacy' | 'terms' | 'withdrawal' | 'licenses';

export interface LegalDocumentsModalProps {
  open: boolean;
  initialTab?: LegalTabId;
  onOpenChange: (open: boolean) => void;
}

const TABS: Array<{ id: LegalTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'privacy', label: 'Privacidade (LGPD)', icon: ShieldCheck },
  { id: 'terms', label: 'Termos de Uso', icon: FileText },
  { id: 'withdrawal', label: 'Arrependimento & Cancelamento', icon: Scale },
  { id: 'licenses', label: 'Licenças Open Source', icon: BookOpen },
];

export function LegalDocumentsModal({
  open,
  initialTab = 'privacy',
  onOpenChange,
}: LegalDocumentsModalProps) {
  const [activeTab, setActiveTab] = React.useState<LegalTabId>(initialTab);

  React.useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  return (
    <ModalContainer
      open={open}
      onOpenChange={onOpenChange}
      role="dialog"
      maxWidth="lg"
      mobileHeight="90%"
      title="Central Legal, Privacidade (LGPD) & Termos"
      description="Versão vigente: 2026-11-26 · Transparência no tratamento de dados, direitos do consumidor e licenças."
    >
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Documentos legais"
          className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3 dark:border-white/10"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`legal-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition ${
                  active
                    ? 'bg-[#09090B] text-white dark:bg-white dark:text-[#09090B]'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#222226] dark:text-slate-200'
                }`}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="max-h-[56vh] space-y-4 overflow-y-auto pr-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          {activeTab === 'privacy' && (
            <section className="space-y-3" data-testid="legal-content-privacy">
              <h3 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                Política de Privacidade — CompanyGen (LGPD Lei nº 13.709/2018)
              </h3>
              <p>
                <strong>1. Controlador e Encarregado (DPO):</strong> Plataforma operada pela equipe{' '}
                <strong>CompanyGen Tecnologia</strong> (contato oficial de atendimento e Encarregado de Dados / DPO:{' '}
                <a href="mailto:privacidade@companygen.store" className="font-semibold text-[#2563EB] underline">
                  privacidade@companygen.store
                </a>{' '}
                e{' '}
                <a href="mailto:suporte@companygen.store" className="font-semibold text-[#2563EB] underline">
                  suporte@companygen.store
                </a>
                ). Os dados cadastrais fiscais (Razão Social, CNPJ e endereço comercial completo do operador) constam nos comprovantes emitidos pela intermediadora Kiwify e mediante solicitação pelo canal oficial.
              </p>
              <p>
                <strong>2. Dados coletados e finalidades:</strong> Coletamos apenas o mínimo necessário para operar sua conta e vitrine:
                (a) nome da loja, e-mail de cadastro e senha com hash gerenciada pelo Supabase Auth (execução de contrato, Art. 7º, V);
                (b) catálogo, preços, chave Pix pública opcional, endereço comercial e fotos enviadas para a vitrine;
                (c) mensagens de texto, áudio e imagens processadas na automação de atendimento WhatsApp configurada pelo lojista;
                (d) logs técnicos de erro e segurança com mascaramento automático de CPF, CNPJ, tokens e e-mails (legítimo interesse e segurança, Art. 7º, IX e Art. 46).
              </p>
              <p>
                <strong>3. Compartilhamento e Transferência Internacional (Art. 33):</strong> Não vendemos nem compartilhamos dados pessoais para publicidade. Os dados podem transitar por infraestrutura em nuvem nos EUA/Brasil/Ásia estritamente necessária ao serviço:
                <strong> Supabase Inc.</strong> (autenticação, PostgreSQL com RLS e storage de mídia),{' '}
                <strong>Google Cloud Run & Firebase Hosting</strong> (hospedagem da aplicação),{' '}
                <strong>Kiwify</strong> (processamento de pagamentos Pix/cartão),{' '}
                <strong>DeepSeek</strong> (processamento sob demanda de IA para textos da loja), e{' '}
                <strong>Google SMTP</strong> (e-mails transacionais de acesso/recuperação).
              </p>
              <p>
                <strong>4. Cookies e Armazenamento Local (Art. 8º):</strong> Utilizamos apenas armazenamento funcional (`localStorage` / `sessionStorage`) indispensável para manter sua sessão autenticada e preferência de tema claro/escuro. Não carregamos cookies de anúncios nem rastreadores de terceiros.
              </p>
              <p>
                <strong>5. Prazos de Retenção (Art. 15 e 16):</strong> Dados da conta e vitrine permanecem ativos enquanto a conta existir. Logs circulares de telemetria técnica e auditoria têm retenção limitada (últimos 150–200 registros por tenant) e registros fiscais/transacionais são mantidos pelo prazo legal aplicável após encerramento.
              </p>
              <p>
                <strong>6. Seus Direitos (Art. 18):</strong> Você pode acessar e corrigir seus dados em <em>Ajustes</em>, exportar cópia estruturada em JSON via <em>Backup (.zip)</em>, revogar consentimentos e solicitar a <strong>exclusão definitiva da sua conta e dados associados</strong> diretamente em <em>Ajustes → Excluir Conta</em> ou escrevendo ao DPO.
              </p>
            </section>
          )}

          {activeTab === 'terms' && (
            <section className="space-y-3" data-testid="legal-content-terms">
              <h3 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                Termos de Uso & Política de Uso Aceitável (Marco Civil Art. 7º)
              </h3>
              <p>
                <strong>1. Objeto e Público (18+):</strong> O CompanyGen é destinado a maiores de 18 anos ou representantes empresariais para criação de vitrines digitais e automação assistida de atendimento comercial.
              </p>
              <p>
                <strong>2. Uso Aceitável e Anti-Spam:</strong> É estritamente proibido utilizar a plataforma ou o módulo WhatsApp para envio de spam em massa sem opt-in do destinatário, phishing, fraude financeira, venda de produtos ilícitos ou coleta abusiva de dados sensíveis (LGPD Art. 11) sem consentimento específico. Mensagens com comandos <code>PARE</code> ou <code>SAIR</code> devem ser respeitadas de imediato.
              </p>
              <p>
                <strong>3. Créditos de IA e Funcionamento:</strong> Pacotes de créditos adquiridos são vinculados à conta após confirmação do pagamento pela Kiwify e não possuem vencimento mensal. Ações manuais no catálogo e ajustes são gratuitas (`0 cr`).
              </p>
              <p>
                <strong>4. Suspensão e Recurso:</strong> Contas que violem estes Termos ou pratiquem abuso de rede/fraude podem ser suspensas preventivamente com aviso no painel e direito a recurso ou solicitação de exportação dos dados via{' '}
                <a href="mailto:suporte@companygen.store" className="font-semibold text-[#2563EB] underline">
                  suporte@companygen.store
                </a>{' '}
                no prazo de até 15 dias.
              </p>
              <p>
                <strong>5. Versionamento (CDC Art. 46):</strong> Versão <code>2026-11-26</code>. Alterações materiais serão comunicadas dentro do painel antes da vigência.
              </p>
            </section>
          )}

          {activeTab === 'withdrawal' && (
            <section className="space-y-3" data-testid="legal-content-withdrawal">
              <h3 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                Direito de Arrependimento (7 dias) & Cancelamento — CDC Art. 49 e Decreto 7.962/2013
              </h3>
              <p>
                <strong>1. Compra Transparente:</strong> Todos os valores apresentados em <em>Planos IA</em> são pacotes avulsos de recarga de créditos em reais (R$), sem assinatura escondida nem taxas ocultas no checkout externo da Kiwify.
              </p>
              <p>
                <strong>2. Arrependimento em até 7 dias:</strong> Para compras online realizadas nos últimos 7 (sete) dias corridos, você pode exercer seu direito de arrependimento e solicitar o reembolso integral, sem multa, diretamente pelo painel de pedidos/reembolso da{' '}
                <strong>Kiwify</strong> (conforme recibo enviado no seu e-mail) ou abrindo um chamado em <em>Ajustes → Suporte</em> informando o ID do pedido.
              </p>
              <p>
                <strong>3. Estorno e Saldo:</strong> Confirmado o estorno ou chargeback pela Kiwify, a compra é revertida automaticamente no extrato de créditos (`cg_credit_ledger`) com notificação enviada para o seu e-mail cadastrado.
              </p>
            </section>
          )}

          {activeTab === 'licenses' && (
            <section className="space-y-3" data-testid="legal-content-licenses">
              <h3 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                Créditos & Licenças Open Source (MIT / BSD / ISC / Apache-2.0)
              </h3>
              <p>
                Este aplicativo utiliza bibliotecas de código aberto cujos avisos de copyright e permissões são mantidos conforme suas respectivas licenças:
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li><strong>React & React DOM</strong> — MIT License (Meta Platforms, Inc.)</li>
                <li><strong>Lucide Icons</strong> — ISC License (Lucide Contributors)</li>
                <li><strong>Tailwind CSS</strong> — MIT License (Tailwind Labs, Inc.)</li>
                <li><strong>Motion (Framer Motion)</strong> — MIT License</li>
                <li><strong>Zod</strong> — MIT License (Colin McDonnell)</li>
                <li><strong>Supabase JS Client</strong> — MIT License (Supabase, Inc.)</li>
                <li><strong>JSZip</strong> — MIT / GPLv3 dual-licensed (Stuart Knightley — usado sob MIT)</li>
                <li><strong>Node QRCode</strong> — MIT License (Ryan Day)</li>
                <li><strong>Recharts / SheetJS (xlsx) / Playwright / Electron</strong> — MIT / Apache-2.0 (avisos completos do runtime Desktop incluídos em <code>LICENSE.electron.txt</code> e <code>LICENSES.chromium.html</code>).</li>
              </ul>
            </section>
          )}
        </div>
      </div>
    </ModalContainer>
  );
}
