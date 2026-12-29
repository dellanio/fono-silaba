# Google Agenda • Fono infantil 1.1

A profissional pode conferir os próximos 30 dias, enviar horários e trazer alterações de eventos vinculados. A integração é opcional. Sem configuração, a agenda local continua disponível. O piloto usa somente casos fictícios.

## Testar sem credenciais

Abra `dist/Fono_Infantil_1.3.html` ou a demonstração de `npm run dev`. Em **Agenda → Google Agenda**, inicie a simulação e confira os horários do consultório. Os nomes aparecem apenas na tela local. A agenda simulada começa com um compromisso pessoal às 12h30. Confirme o primeiro lote para criar os eventos fictícios. Em **Simular mudança no Google**, alterne entre remarcação e cancelamento e revise o resultado. Na ausência de atendimentos elegíveis, a simulação cria outro horário ocupado.

Recarregar a página encerra a conexão fictícia. As alterações já confirmadas na agenda local seguem as preferências de armazenamento do navegador. Cada versão da prévia tem armazenamento próprio.

## Configurar o servidor com uma conta de teste

1. Use uma conta Google de teste, de preferência com a agenda principal vazia. Crie ou selecione um projeto no [Google Cloud](https://console.cloud.google.com/), ative a **Google Calendar API** e configure o consentimento OAuth. Inclua o usuário de teste quando o projeto estiver restrito a testadores.
2. Crie um cliente OAuth do tipo **Aplicativo da Web**. Cadastre exatamente `http://127.0.0.1:3210/api/calendar/callback` como URI de redirecionamento. Se optar por abrir o consultório em `http://localhost:3210`, cadastre também `http://localhost:3210/api/calendar/callback`. Do login ao retorno, mantenha a mesma origem.
3. No computador do consultório, gere uma chave local uma única vez. Use `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Mantenha a chave fora do repositório, da pasta do banco e das cópias de dados. Alterá-la exige reconectar a conta.
4. Na raiz do projeto, copie `.env.example` para `.env`. Preencha apenas o arquivo local com o identificador do cliente, o segredo e a chave gerada. Restrinja o arquivo à pessoa responsável. Nunca inclua valores reais em commits, relatórios de erro ou na prévia.
5. Com Node.js 24, rode os comandos abaixo. Se as três variáveis já estiverem no ambiente, `npm start` também funciona. A leitura do arquivo local exige a opção `--env-file`.

```sh
npm ci
npm run build
node --env-file=.env server/index.mjs
```

Abra [o consultório local](http://127.0.0.1:3210), entre na conta de teste e selecione **Agenda → Google Agenda → Conectar Google Agenda**. Escolha a conta de teste no Google, confira as permissões e autorize. A conexão sozinha não envia horários. Ao voltar, use **Conferir alterações**. O servidor acessa o Google pela internet. O consultório continua restrito ao computador local.

O cliente pede `openid` para distinguir as contas pelo identificador retornado pelo Google e `https://www.googleapis.com/auth/calendar.events.owned` para ler e alterar eventos em calendários do usuário. Essa permissão é mais ampla que o uso do piloto, que consulta somente `primary`. O servidor solicita acesso offline para renovar a autorização entre sessões. Não há sincronização em segundo plano.

## O que será sincronizado

Na versão 1.3, a sincronização considera apenas a agenda pessoal da titular. Horários de outros profissionais ficam no consultório. A agenda da equipe não exibe compromissos particulares do Google. Uma alteração importada deve respeitar os horários da criança com qualquer profissional. Consulte o [guia da equipe](equipe.md).

A janela começa hoje e termina no fim do 30º dia, no horário de São Paulo. Cada ocorrência de uma série do consultório é um horário separado. Só horários agendados são enviados como novos eventos.

| Situação | Resultado após a confirmação |
| --- | --- |
| Novo horário local livre | Evento privado com o título escolhido, data, início e fim, sem convidados ou lembretes. |
| Remarcação local | O horário anterior fica cancelado. A conferência propõe remover o evento vinculado e criar o novo quando estiver dentro do período e livre. |
| Cancelamento local | Remove o evento vinculado se o horário ainda corresponder ao anterior. |
| Remarcação de evento vinculado no Google | Cancela o horário local original, cria o novo e transfere o vínculo. Mantém a criança e a origem de uma reposição. |
| Cancelamento confirmado no Google | Propõe cancelar o horário vinculado. Uma sessão já iniciada impede a alteração. |
| Compromisso pessoal novo ou recorrente | Reserva o intervalo como **Ocupado · Google Agenda**. Não cria ficha nem sessão. Eventos marcados como livres não reservam horário. |
| Conflito | Preserva os registros e explica o problema. Os outros horários podem ser confirmados. |

O título padrão é **Ocupado**. A alternativa é **Atendimento**. A preferência vale para os horários sincronizados dentro da janela. Nomes de crianças, contatos, fichas, anotações, documentos, valores e links da família ficam fora dos pedidos de gravação. A leitura solicita horários e metadados para conferência e detecção de conflitos, sem títulos, descrições ou contatos dos eventos pessoais. Alterar o título manualmente no Google não renomeia a ficha.

Durante a conferência, expanda os horários ocupados. Confira em especial alterações com sessão iniciada, mudanças dos dois lados, coincidência de horários e compromissos movidos para fora do período. Eventos vinculados com convidados, recorrência, dia inteiro ou formatos incompatíveis precisam de revisão manual. O aviso no formulário permite continuar usando a agenda local. Resolva as divergências e confira novamente antes do envio.

## Falhas, desconexão e cópias

- A conferência expira em dez minutos e vale para a sessão que a iniciou. O servidor relê o calendário na confirmação. Se os dados mudaram, faça nova conferência. Se outra aba salvou o consultório, recarregue a agenda local.
- As gravações no Google são individuais. Em caso de interrupção, parte do lote pode já ter chegado ao Google. Confira as duas agendas antes de repetir. O servidor reserva identificadores antes de enviar, reutiliza os mesmos na retomada e verifica a versão de cada evento antes de apagá-lo ou atualizá-lo.
- **Desconectar** remove a credencial local e as faixas de disponibilidade e tenta revogar a autorização. Os eventos já enviados e os horários locais permanecem. Se o Google estiver indisponível, revise as permissões na [conta Google](https://myaccount.google.com/connections). Reconectar a mesma conta recupera os vínculos. Uma conta diferente tem vínculos independentes.
- A credencial de renovação fica cifrada no banco local. O ZIP da conta e os PDFs não incluem a conexão. A cópia integral do banco contém as credenciais cifradas e dados clínicos do piloto. Proteja essa cópia separadamente da chave. Na restauração, a conexão fica desativada até nova autorização. Confira os horários antes de sincronizar uma cópia antiga.

## Roteiro de validação

Execute `npm test`. Os testes automatizados usam PostgreSQL local temporário e respostas simuladas do Google. Para um ensaio externo, comece com um único horário fictício e a agenda de teste vazia. Autorize, revise e confirme. Confira no Google a privacidade, o título, o horário e a ausência de dados pessoais. Altere a hora pelo Google e confira a remarcação no consultório. Tente criar uma sobreposição, simule uma sessão em andamento e verifique os bloqueios. Cancele o evento de teste, confirme na agenda local e desconecte. A integração requer esse ensaio com credenciais próprias antes de uso externo.

## Referências técnicas

- [Autorização OAuth para aplicações web](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Permissões da API do Google Agenda](https://developers.google.com/workspace/calendar/api/auth)
- [Consulta de eventos](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)
- [Criação de eventos](https://developers.google.com/workspace/calendar/api/guides/create-events)
- [Controle de versões e atualizações condicionais](https://developers.google.com/workspace/calendar/api/guides/version-resources)
