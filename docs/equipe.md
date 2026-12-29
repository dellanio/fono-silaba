# Equipe e agenda por profissional • Fono infantil 1.3

A fase 3 do planejamento prevê um consultório pequeno com vários profissionais. A titular mantém as fichas e delega horários a outras contas no mesmo servidor local. Use somente dados fictícios.

## Experimentar em dois minutos

1. Abra **Equipe** no HTML. No exemplo inicial, Marina e Beatriz têm crianças diferentes às 9h. Use o filtro de profissional para comparar as duas agendas.
2. Em **Ver como**, escolha **Profissional · Beatriz Lima**. Abra **Atender** no horário de Caio. Em **Descrever ações**, registre uma tentativa sem apoio e outra com apoio.
3. Selecione **Salvar rascunho** e depois **Retomar sessão**. Confira as duas tentativas e 50% sem apoio. Use **Revisar** e **Confirmar e finalizar**. O horário passa a **Presente**. Use **Ver sessão** para consultar a evolução.
4. Escolha **Recepção · Clara Souza**. Confira a presença de Caio. A recepção vê a situação do horário sem acesso ao texto da evolução.
5. Volte à titular. Em **Pessoas e acessos**, teste **Convidar pessoa** com um e-mail fictício e use **Simular aceite**.

A prévia cria uma cópia da agenda ao abrir **Equipe** pela primeira vez. Convites, acessos e registros feitos nessa cópia duram até recarregar a página. As outras telas continuam usando os dados pessoais da demonstração.

## Revisar os acessos na versão 1.4

Na conta titular, abra **Equipe → Auditoria**. Escolha **Perfil → Profissional** e aplique os filtros para conferir quem consultou ou salvou o atendimento. Para revisar convites e revogações, limpe o filtro de perfil e selecione a área **Conta e equipe**. Quem participa de um consultório compartilhado pode consultar apenas a auditoria do próprio consultório. Veja o [roteiro de verificação](auditoria.md).

## Testar com contas independentes

Siga as [instruções do servidor local](../README.md#testar-o-consultório-com-login). Use perfis de navegador distintos no mesmo computador ou saia de uma conta antes de entrar na outra. Duas abas do mesmo perfil compartilham o login.

1. Na conta titular, carregue o exemplo fictício ou cadastre uma criança. Registre o consentimento de teste e pelo menos uma meta ativa para testar o atendimento.
2. Abra **Equipe → Pessoas e acessos → Convidar pessoa**. Confira o e-mail e escolha **Profissional** ou **Recepção**. Após **Criar convite**, copie o código. Ele aparece uma única vez. Entregue-o diretamente à pessoa convidada. Não há envio de e-mail.
3. Na segunda conta, use o mesmo e-mail fictício informado no convite. Para o atendimento, cadastre nome e CRFa de teste. Para o trabalho administrativo, marque **Cadastro para recepção** ao criar a conta.
4. Abra **Equipe → Entrar com código**, cole o código e selecione **Aceitar convite**. Se a conta participar de vários consultórios, use o seletor para escolher a equipe.
5. Na conta titular, clique em **Atualizar**. Em **Agenda da equipe → Novo horário**, escolha o profissional e a criança. Confirme a data, hora, duração e número de semanas. Na conta profissional, atualize a agenda e abra o horário na data escolhida.

O código vale por 48 horas e só pode ser usado uma vez pela conta com o e-mail indicado. Se perder o código, cancele o convite pendente e crie outro. O piloto não verifica externamente e-mail, identidade ou inscrição no conselho. O vínculo registra nome e CRFa informados na aceitação. Mudanças posteriores no perfil pessoal não alteram esse registro.

## O que cada pessoa pode fazer no consultório compartilhado

| Ação | Titular | Profissional | Recepção |
| --- | --- | --- | --- |
| Consultar horários | Toda a equipe | Apenas os atribuídos ao vínculo | Toda a equipe |
| Criar horários, séries e reposições | Sim | Não | Sim |
| Remarcar, registrar presença, falta ou cancelamento | Toda a equipe | Seus horários | Toda a equipe |
| Registrar tentativas e evolução | Agenda pessoal e pendências após saída | Seus atendimentos autorizados | Não |
| Consultar fichas completas, familiares, documentos e financeiro | Sim | Não | Não |
| Convidar e revogar acessos | Sim | Não | Não |

Os menus fora de **Equipe** pertencem à própria conta. Em **Hoje** e **Agenda**, a titular acompanha os horários pessoais. Em **Crianças**, vê também os registros da equipe. A ficha indica o autor da evolução e permite consultar os rascunhos dos convidados em modo de leitura. A titular gerencia a atividade para casa e a vinculação financeira de sessões concluídas. A conclusão pela equipe não debita pacotes automaticamente.

## Regras da agenda

- Profissionais diferentes podem atender ao mesmo tempo, desde que sejam crianças diferentes. O sistema recusa sobreposição para a mesma criança ou o mesmo profissional, inclusive em séries de até 52 semanas.
- A remarcação cancela o horário anterior e preserva o vínculo com a criança e o profissional. Para trocar de profissional em um horário sem sessão, cancele e agende de novo.
- A confirmação de presença fica disponível a partir da data do atendimento, no fuso de São Paulo. Um horário com sessão iniciada fica protegido contra cancelamento e remarcação.
- Para uma falta justificada, use **Agendar reposição**. A reposição é avulsa, posterior à falta e mantém criança e profissional. A falta só aparece como **Reposta** depois da presença na reposição.
- O [Google Agenda](google-agenda.md) sincroniza apenas os horários pessoais da titular. Eventos externos privados não aparecem na agenda da equipe. Confira esses compromissos separadamente.

## Acesso e continuidade

A agenda compartilhada carrega os horários sem as anotações clínicas. Ao abrir a sessão, o servidor confere vínculo, profissional, data, situação da ficha, consentimento e horário. Só então fornece as metas e os dados daquele atendimento. Uma nova sessão exige metas ativas. O servidor confere de novo a autorização ao salvar e define a autoria na conclusão. A revisão de uma evolução já finalizada fica com a titular.

O profissional deve usar **Salvar rascunho** antes de interromper o atendimento. Alterações feitas pela recepção em outros horários não impedem salvar a sessão do convidado. Se a mesma sessão mudar, o sistema bloqueia a substituição e oferece uma cópia das contagens e anotações para conferência. Atualize a agenda e revise o registro antes de reaplicar alterações. Uma falha temporária de conexão mantém a edição aberta para nova tentativa.

A titular pode usar **Revogar acesso** e o convidado pode usar **Sair da equipe**. O servidor recusa novos acessos imediatamente. A aba aberta verifica o vínculo ao voltar ao primeiro plano e periodicamente. Ao confirmar a perda de acesso, fecha o atendimento. Alterações ainda não salvas podem se perder.

- Horários e evoluções ficam no consultório de origem. Um novo convite cria outro vínculo, sem liberar a agenda anterior.
- Para uma presença sem evolução ou um rascunho deixado por quem saiu, abra a data original em **Equipe** e use **Resolver pendência**. Revise o registro antes de concluir. O horário conserva o nome original e a conclusão fica em nome da titular.
- A [restauração do backup](backup-local.md) encerra acessos e convites na cópia restaurada. Confira as pendências e faça novos convites para voltar a compartilhar a agenda.

## Verificação

Para executar apenas os testes de equipe, use `node --test --test-concurrency=1 tests/team-*.test.mjs` na raiz do projeto. Os testes da API usam contas fictícias e bancos temporários. O comando `npm test` verifica o conjunto completo.
