import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, CircleHelp, Landmark, Unplug, type LucideIcon } from 'lucide-react';
import { PageHead, Sheet, corDaTela, type Cor } from '../components/ui';

/**
 * Ajuda: o fluxo real do app, com foco no Open Finance (Pluggy).
 */

const PRIMEIROS_PASSOS = [
  { to: '/setup', title: 'Conecta o banco', text: 'As compras e as faturas passam a vir sozinhas.' },
  { to: '/salary', title: 'Põe os salários', text: 'O teu e o da outra pessoa, já com os descontos.' },
  { to: '/bills', title: 'Vê o que falta pagar', text: 'As contas do mês, com a fatura do cartão junto.' },
  { to: '/mes', title: 'Confere se sobrou', text: 'O resumo mostra o que entrou, o que saiu e a diferença.' },
];

function Topic({ id, title, cor, Icon, children }: { id: string; title: string; cor: Cor; Icon: LucideIcon; children: ReactNode }) {
  return (
    <div id={id}>
      <Sheet title={title} cor={cor} Icon={Icon}><div className="space-y-2.5">{children}</div></Sheet>
    </div>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group border-b border-line py-3 first:pt-0">
      <summary className="cursor-pointer font-semibold marker:text-ink-2">{q}</summary>
      <div className="mt-2 space-y-2 pl-4 text-ink-2">{children}</div>
    </details>
  );
}

const Pluggy = () => (
  <a href="https://my.pluggy.ai" target="_blank" rel="noreferrer" className="link">my.pluggy.ai</a>
);

export default function Help() {
  return (
    <div className="space-y-4">
      <PageHead title="Ajuda" />

      <section>
        <ol className="grid gap-3 sm:grid-cols-2 amplo:grid-cols-4">
          {PRIMEIROS_PASSOS.map((p, i) => (
            <li key={p.to} data-cor={corDaTela(p.to)}>
              <Link to={p.to} className="cell flex h-full items-start gap-3 hover:ring-2 hover:ring-[var(--c)]">
                <span className="selo font-bold">{i + 1}</span>
                <span>
                  <span className="block font-bold">{p.title}</span>
                  <span className="mt-0.5 block text-[15px]">{p.text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <div className="mosaico">
        <Topic id="conectar" title="Conectar o banco" cor="casa" Icon={Landmark}>
          <ol className="list-decimal space-y-2 pl-5">
            <li>
              Abre <Link to="/setup" className="link">Configuração</Link> e acha a parte <strong>Bancos</strong>.
            </li>
            <li>
              Cola o Client ID e o Client Secret do painel da Pluggy, clica em <strong>Salvar chaves</strong> e depois em <strong>Testar</strong>. Se o servidor já tem chaves, pula esta parte.
            </li>
            <li>
              Clica em <strong>Conectar um banco</strong> e procura o teu pelo nome. Se aparecer “Meu Pluggy” na lista, é um atalho pros bancos que tu já autorizou lá.
            </li>
            <li>
              Entra com o teu login do banco. Essa tela é da Pluggy com o banco, e a tua senha <strong>não fica no IAsConta</strong>.
            </li>
            <li>Autoriza o compartilhamento e espera os lançamentos chegarem.</li>
            <li>
              Clica uma vez em <strong>Ligar atualização automática</strong>. Daí em diante, o banco avisa quando tem novidade.
            </li>
          </ol>
          <p>
            As compras aparecem em <Link to="/transactions" className="link">Gastos</Link>, uma linha por cartão. As faturas viram contas em <Link to="/bills" className="link">Contas a pagar</Link>.
          </p>
        </Topic>

        <Topic id="regras" title="Como o app faz a conta" cor="ajuste" Icon={Calculator}>
          <p>
            <strong>Cada um conecta o próprio banco.</strong> Assim o lançamento já chega com o nome de quem gastou, quando o banco informa.
          </p>
          <p>
            <strong>A fatura entra uma vez só.</strong> Enquanto o banco não publica a fatura fechada, o app mostra a soma das compras do cartão em destaque e já conta esse valor no que falta pagar. Quando a fatura oficial chega, com créditos e estornos, ela toma o lugar da soma.
          </p>
          <p>
            <strong>O que tu corrige fica corrigido.</strong> Mudou o valor ou a descrição de um lançamento que veio do banco? A próxima atualização não mexe nele.
          </p>
        </Topic>

        <Topic id="desconectar" title="Desconectar um banco" cor="ajuste" Icon={Unplug}>
          <p>
            Em <Link to="/setup" className="link">Configuração</Link>, clica na lixeira ao lado do banco. Os lançamentos e as faturas que vieram dele também saem do app.
          </p>
          <p>
            Pra encerrar de vez, cancela a autorização em <Pluggy />. É um direito teu, garantido pelo Open Finance e pela LGPD, e lá tu também vê todos os bancos que tão compartilhando dados.
          </p>
        </Topic>

        <Topic id="duvidas" title="Dúvidas" cor="conversa" Icon={CircleHelp}>
          <div>
            <Faq q="Conectei o banco e o cartão não apareceu">
              <p>
                Vê em Configuração se o banco tá “Em dia” e clica no botão de atualizar ao lado dele. As compras do cartão ficam em Gastos, na linha do cartão. Compra que ainda tá pendente no banco pode demorar um pouco.
              </p>
            </Faq>
            <Faq q="A fatura tá diferente da que aparece no app do banco">
              <p>
                Se ela tá em destaque, ainda é a soma das compras. A oficial, que o banco publica depois, já vem com créditos, estornos e ajustes, e substitui essa.
              </p>
            </Faq>
            <Faq q="Um lançamento veio errado do banco">
              <p>Em Gastos, clica no valor e corrige, ou usa o lápis. A próxima atualização não desfaz o que tu mudou.</p>
            </Faq>
            <Faq q="Apaguei um lançamento. Ele volta?">
              <p>
                Não. O que veio do banco fica escondido nas próximas atualizações. Se é um lançamento que se repete e só precisa de ajuste, prefere editar.
              </p>
            </Faq>
            <Faq q="O banco tá pedindo login de novo">
              <p>
                Acontece quando tu troca a senha, ou de tempos em tempos, por segurança do banco. Clica em Conectar um banco, autoriza de novo e depois atualiza.
              </p>
            </Faq>
            <Faq q="Apareceu ITEM_USER_ALREADY_EXISTS">
              <p>
                O banco já estava conectado na Pluggy. Em Configuração, abre “O banco já estava conectado na Pluggy” e cola o ID do item pra aproveitar a conexão.
              </p>
            </Faq>
            <Faq q="Preciso pagar a Pluggy?">
              <p>
                Cada um cria a própria conta gratuita no painel da Pluggy e valem os limites do plano que escolher. Se o servidor já tiver chaves, nem precisa criar.
              </p>
            </Faq>
          </div>
        </Topic>
      </div>
    </div>
  );
}
