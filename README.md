# IAsConta

<p align="center"><img src="frontend/public/icones/icone-512.png" width="96" alt=""></p>
<p align="center"><em>"E as conta?" "A IA resolve."</em></p>

As contas da casa em forma de conversa, pra casal. Cada gasto vira um balão, a conta que vai vencer aparece na semana, e os dois mexem nos mesmos dados, cada um com o seu login. Também anota pelo WhatsApp e puxa os lançamentos do banco.

![Tela inicial: a conversa, as contas da semana, o saldo e o calendário do mês](docs/conversa.png)

Os nomes e os valores das imagens são inventados.

## O que ele faz

- **Conversa**: escrever "gastei 50 no mercado" já anota. A tela mostra quem gastou, as contas da semana, a que atrasou com o botão de pagar, o saldo do banco e o calendário do mês.
- **Dois logins, os mesmos dados**: em Configuração, "Chamar a outra pessoa" gera um link que vale 7 dias e serve uma vez. Quem aceita passa a ver e mexer nas mesmas contas. Separar devolve a cada um o que é seu.
- **Recados**: no meio da conversa dá pra escrever pra outra pessoa. Se o texto for um gasto, ele vira lançamento.
- **Mês**: quanto entrou, quanto saiu, quanto sobra, pra onde foi, quem gastou e quais prestações estão acabando.
- **Contas e gastos**: contas fixas com vencimento, parcelas ligadas entre si, categorias e formas de pagamento.
- **Metas, investimentos, rendas e visão do ano.**
- **WhatsApp** (Evolution API): anota gasto e responde perguntas num grupo ou numa conversa.
- **Banco** (Pluggy, Open Finance): contas, cartões, faturas e parcelas, sem lançar duas vezes.
- **Importação** de CSV do Nubank, PDF da Caixa e planilha.
- **No celular**: instala pela tela de início, sem loja.

![O mês: saldo, entradas, gastos, calendário das contas e categorias](docs/mes.png)

![No celular: conversa, contas e metas](docs/celular.png)

### Instalar no celular

Abra o endereço do app no telefone:

- **iPhone (Safari)**: Compartilhar, depois **Adicionar à Tela de Início**.
- **Android (Chrome)**: menu de três pontos, depois **Instalar app** ou **Adicionar à tela inicial**.

Precisa de internet pra funcionar, e o endereço precisa ter HTTPS.

## Rodar

Precisa de Docker com Compose.

```bash
git clone https://github.com/JesielPfeifer/IAsConta.git
cd IAsConta

cp .env.example .env                   # senhas, chaves e domínio
cp backend/.env.example backend/.env   # opções do app
docker network create easypanel        # rede usada pelo compose, só na primeira vez
```

Preencha o `.env` (cada campo está explicado na [tabela](#variáveis)).

**Só na primeira vez, com o banco vazio**, crie as tabelas:

```bash
docker compose build api
docker compose run --rm --entrypoint sh api -c '
  npx prisma db push --skip-generate &&
  for m in prisma/migrations/2*; do
    npx prisma migrate resolve --applied "$(basename "$m")" || exit 1
  done'
```

Isso cria o banco direto do schema e marca as migrações como aplicadas. Elas não montam um banco do zero, porque a tabela dos números de WhatsApp nunca foi criada por uma delas. Não rode esse passo num banco que já tem dados.

Depois, suba tudo:

```bash
docker compose up -d --build
```

| Serviço | Endereço no computador |
|---|---|
| App | http://localhost:3002 |
| API | http://localhost:3001 |
| Evolution API | http://localhost:8082/manager |

As portas só escutam em `127.0.0.1`. Pra abrir pra fora, ponha um proxy com HTTPS na frente do serviço `web`. O compose já traz as etiquetas do Traefik, que usam o `APP_DOMAIN`. O `easypanel-compose.yml` é a versão pro Easypanel, com as mesmas variáveis preenchidas na tela dele.

### Variáveis

No `.env` da raiz, lido pelo Docker Compose:

| Variável | Pra que serve |
|---|---|
| `APP_DOMAIN` | Domínio do app na regra do Traefik. Sem domínio, `localhost` |
| `CORS_ORIGINS` | Endereços que podem chamar a API pelo navegador, separados por vírgula |
| `POSTGRES_PASSWORD` | Senha do banco. Só letras e números, porque entra numa URL |
| `EVOLUTION_API_KEY` | Chave da Evolution API |
| `JWT_SECRET` | Assina o login |
| `BOT_API_KEY` | Conversa interna entre o bot e a API |
| `EVOLUTION_WEBHOOK_SECRET` | Confere os avisos que chegam do WhatsApp |
| `PLUGGY_WEBHOOK_SECRET` | Confere os avisos que chegam da Pluggy |

Gere cada segredo com `openssl rand -hex 32`, um diferente pra cada variável. Sem os segredos de webhook a API não sobe.

`POSTGRES_PASSWORD` só define a senha quando o banco é criado. Num banco que já existe, ponha a senha que ele já usa.

No `backend/.env`, estas são opcionais:

| Variável | Pra que serve |
|---|---|
| `GROQ_API_KEY`, `GROQ_MODEL` | Perguntas à IA e frases que as regras locais não entendem. Anotar gasto funciona sem ela |
| `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` | Credenciais da Pluggy pro servidor inteiro |
| `WHATSAPP_GROUP_ID` | Limita o bot a um grupo |

A chave da Groq, as credenciais da Pluggy, o grupo do WhatsApp e os nomes do casal também podem ser postos por usuário, em Configuração. Preencha os nomes como eles aparecem nos Pix entre vocês, porque é assim que o app reconhece uma transferência de um pro outro.

### Atualizar

Uma instalação antiga pode não ter `APP_DOMAIN`, `POSTGRES_PASSWORD` e `EVOLUTION_API_KEY` no `.env` da raiz. Ponha as três antes, com os valores que ela já usa. Pra ver a senha do banco e a chave da Evolution em uso:

```bash
docker compose exec postgres printenv POSTGRES_PASSWORD
docker exec contas-evolution-api printenv AUTHENTICATION_API_KEY
```

Depois:

```bash
docker compose exec -T postgres pg_dump -U postgres contas > ../iasconta-backup.sql
git pull
docker compose up -d --build api web
docker exec iasconta-web nginx -s reload
```

As migrações novas rodam sozinhas quando a API sobe. Os dados ficam nos volumes do Docker, e o `.env` não é versionado. Guarde o backup fora da pasta do projeto: ele tem todos os lançamentos.

## WhatsApp

Em Configuração, leia o QR code com o telefone que vai ser o bot e escolha o grupo autorizado. Sem grupo escolhido, qualquer pessoa que escrever pra esse número pode receber as respostas do bot.

| Mensagem | Resposta |
|---|---|
| `gastei 50 no mercado` | Anota o gasto |
| `saldo` | Resumo do mês |
| `gastos` ou `gastos mercado` | Gastos por categoria |
| `contas a vencer` | O que falta pagar |
| `saude` | Como o mês está indo |
| `onde economizar` | Sugestão da IA com os dados do mês |
| `investimentos` | Total investido |
| `meta viagem` | Quanto falta pra meta |
| `ajuda` | Lista completa |

A mensagem passa primeiro pelos comandos, depois por regras locais e só então pela Groq.

## Banco (Pluggy)

Ponha as credenciais em Configuração e conecte a conta pela janela da Pluggy. Pra testar sem banco de verdade, use o conector Pluggy Bank, com `user-ok` e `password-ok`. A fatura do cartão conta uma vez só no mês, mesmo com as compras dela listadas.

## Segurança

- Login em cookie que o JavaScript da página não lê, com bloqueio de 15 minutos depois de 5 senhas erradas.
- Limite de tentativas por IP nas rotas de login.
- Avisos do WhatsApp e da Pluggy só entram com o segredo certo.
- Quem entrou pelo convite não vê nem troca as chaves de quem convidou.
- Não ponha senha, chave nem dado de gente de verdade em código, exemplo, imagem, commit ou PR.

## Desenvolvimento

React 19, Vite e Tailwind no `frontend/`. Node 22, Express, Prisma e PostgreSQL no `backend/`.

```bash
docker compose up -d postgres redis evolution-api

cd backend
npm install
npx prisma generate
npm run dev        # http://localhost:3001

cd ../frontend
npm install
npm run dev        # http://localhost:5173
```

Fora do Docker, a API lê só o `backend/.env`. Antes do `npm run dev`:

- Copie do `.env` da raiz `JWT_SECRET`, `BOT_API_KEY`, `EVOLUTION_API_KEY`, `EVOLUTION_WEBHOOK_SECRET` e `PLUGGY_WEBHOOK_SECRET`. Sem os dois segredos de webhook ela não sobe.
- No `DATABASE_URL`, ponha a senha do banco e troque `postgres:5432` por `localhost:5555`.
- No `EVOLUTION_API_URL`, use `http://localhost:8082`.

Os testes do servidor usam um banco descartável:

```bash
cd backend
TEST_DATABASE_URL=postgresql://postgres:senha@localhost:5432/teste npm test
```

```
backend/
  prisma/       schema e migrações
  src/api/      rotas e serviços
  src/bot/      WhatsApp e interpretação das mensagens
  src/parsers/  arquivos do Nubank e da Caixa
  test/
frontend/
  public/       landing, ícones e manifesto
  src/          telas, componentes e hooks
```

## Versões

Os commits seguem [Conventional Commits](https://www.conventionalcommits.org/pt-br/). Em **Actions > Release > Run workflow** a versão é calculada pelos commits e publicada com as notas. Pra ver antes, rode `./scripts/release.sh --dry-run`.

## Como foi feito

O IAsConta nasceu como um experimento de engenharia agêntica: código escrito por agentes de IA, com pull requests e revisão automática.
