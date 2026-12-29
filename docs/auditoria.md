# Auditoria do consultório • Fono infantil 1.4

A titular pode conferir quem salvou uma evolução, quando um link foi aberto pela primeira vez e quais acessos da equipe foram revogados. O piloto usa somente dados fictícios. A versão 1.4 dá continuidade à agenda compartilhada da 1.3 e cobre a revisão de acessos e consentimentos prevista no planejamento.

## Consultar e exportar

1. Abra **Equipe → Auditoria** ou **Meu consultório → Auditoria**. Pelo **Prontuário → Auditoria**, a seleção já começa com a criança da ficha.
2. Escolha área, perfil, criança e período. No celular, toque em **Filtros**. As datas incluem os dias inicial e final no horário de São Paulo. Selecione **Aplicar filtros**.
3. Abra uma linha para ver os segundos, o número do registro e, quando disponível, a referência do item. O mesmo link mantém a referência ao longo das ações. **Filtrar por esta criança** mantém os demais filtros aplicados.
4. Use **Mostrar mais** para avançar em grupos de 30. **Atualizar** busca as ações mais recentes. A consulta e o CSV usam o mesmo limite de registros para que novas gravações não desloquem os resultados durante a leitura.
5. Ao escolher **Exportar CSV**, confira o total. **Baixar CSV** inclui todas as páginas da seleção, até 10 mil registros. Acima disso, reduza o período ou refine os filtros. Uma alteração de filtros precisa ser aplicada antes de exportar.

O CSV contém número do registro, data, hora, área, ação e perfil. A opção de incluir nomes da equipe e das crianças começa desmarcada a cada exportação. O nome do responsável pelo link e as referências internas ficam fora do CSV. Mesmo sem nomes, guarde o arquivo em local privado. Para conferir a preparação da exportação com ou sem nomes, limpe os filtros e procure em **Conta e equipe**.

## O que o servidor registra

| Área | Operações registradas |
| --- | --- |
| Conta e equipe | Criação da conta, entrada, saída, perfil, convite, aceite, cancelamento, revogação, saída da equipe, consulta da agenda por pessoa convidada, exportação de auditoria e restauração |
| Consentimentos | Registro, alteração e retirada do consentimento |
| Prontuário | Cadastro, mudanças de ficha, situação e metas, importação, consulta de atendimento pela equipe, gravação de rascunho, finalização, início de correção e versão do plano |
| Agenda | Agendamento, reposição, mudanças de presença e situação, conexão, desconexão e sincronização do Google Agenda |
| Família | Edição da atividade, criação e revogação do link, primeira abertura de link individual e resposta ou atualização |
| Documentos | Emissão de relatório e recibo, preparação de PDF ou ZIP, registro e acesso à via assinada |
| Financeiro | Registro de cobrança, pagamento e vínculo entre sessão e cobrança |

O servidor identifica a conta pela sessão. Cada pessoa só pode consultar e exportar o histórico do consultório do qual é titular. A participação em outro consultório não dá acesso ao histórico dele. A autoria de uma ação da equipe decorre do vínculo autenticado. Para convites aceitos, a tela pode mostrar o nome registrado no vínculo. A titular e as crianças aparecem com os nomes do cadastro na consulta.

Em links individuais, **Destinatário do link** mostra para quem o acesso foi criado. A abertura indica uso do link por alguém com acesso ao endereço. A identidade de quem usou o dispositivo permanece desconhecida. Links antigos sem destinatário não registram a primeira abertura.

A partir da versão 1.5, a área **Prontuário** distingue a [recuperação confirmada de uma contagem](recuperacao-contagem.md) dos salvamentos de rascunho. Os números, a sequência de toques e a chave de recuperação ficam fora do evento. Vários toques podem resultar em uma única gravação.

## Limites e armazenamento

- O HTML e o servidor de desenvolvimento exibem exemplos simulados. Recarregar a aba reinicia o histórico de demonstração. Os CSVs de exemplo trazem a origem **Simulação**.
- No [servidor local com login](../README.md#testar-o-consultório-com-login), a tabela de eventos começa com as operações feitas a partir da atualização. Não há reconstrução de ações anteriores.
- A tabela guarda horário, ação, perfil e identificadores. Nomes são consultados nas tabelas de origem. Anotações, respostas, conteúdo dos documentos, senhas, códigos de convite e endereços de acesso ficam fora dos eventos.
- O histórico acompanha gravações confirmadas. O salvamento automático pode gerar vários registros de rascunho. Tentativas de login malsucedidas, cliques, leituras da ficha pessoal já carregada e verificações periódicas de permissão ficam de fora. Preparar um arquivo não confirma que ele foi salvo ou entregue.
- A aplicação não oferece edição ou exclusão dos eventos. O banco limita a leitura por consultório e nega alterações e exclusões à função da aplicação. Um administrador com acesso direto ao banco ainda pode modificá-lo.
- O [backup local](backup-local.md) inclui o histórico de todas as contas e fica sem criptografia. A restauração acrescenta eventos na cópia. O ZIP do consultório não leva a auditoria.

## Conferência antes do piloto

1. No HTML, selecione **Área → Família**. A demonstração inicial tem três eventos de exemplo. Abra um deles e confira o destinatário. No diálogo do CSV, confirme que os nomes estão desmarcados.
2. No servidor, siga o [teste com duas contas](equipe.md#testar-com-contas-independentes). Consulte um atendimento como profissional convidada. Volte à conta titular e confira o registro pelo prontuário. Revogue o acesso e verifique que a outra conta perdeu acesso à agenda compartilhada.
3. Gere um [link local de atividade](../README.md#portal-no-servidor-local), abra duas vezes e responda. Retire o consentimento da ficha. Confira a abertura única, a resposta, a revogação e a retirada do consentimento. Tente reabrir o link antigo.
4. Exporte uma seleção sem nomes, atualize a lista e reinicie o servidor. Confira o registro da exportação e a permanência do histórico.
5. Para repetir a verificação automatizada, execute `npm run build` e `npm test`. Os testes criam bancos temporários.

## Decisões pendentes para uso real

| Decisão | Responsável proposto pela aprovação | Como validar | Situação |
| --- | --- | --- | --- |
| Consentimento, retirada e identificação do destinatário | Responsável clínica e equipe de privacidade | Revisar o roteiro com dois responsáveis e conferir a revogação de todos os links ativos | Pendente |
| Perfis, registro de consultas e acesso aos CSVs | Responsável clínica e equipe de privacidade | Repetir o teste de duas contas para profissional e recepção e revisar os campos exportados | Pendente |
| Retenção, exclusão e proteção das cópias | Equipe de privacidade e operação | Definir prazos, testar a recuperação e validar o descarte em ambiente separado | Pendente |
| Assinaturas e integridade do histórico | Responsável clínica e equipe técnica | Conferir as vias com validação externa e revisar os privilégios de administração do banco | Pendente |
