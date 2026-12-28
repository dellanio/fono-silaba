# Fono infantil 0.9 • Plano individual e revisão periódica

A versão 0.9 começa a fase 3 pelo plano individual (PEI). A profissional reúne metas da ficha, define como trabalhá-las e marca quando quer rever as estratégias. O plano é um registro separado da evolução de cada sessão e dos relatórios por destinatário.

## Experimentar com dados fictícios

1. Na prévia HTML, abra **Hoje → Revisões de planos → Lia Martins**. A prioridade, as estratégias, as orientações e a data de revisão pertencem à versão 1. As duas metas do plano têm tentativas em oito sessões finalizadas. Em **Nomear objetos**, confira 69 tentativas, das quais 31 foram acertos sem apoio, 22 com apoio e 16 erros.
2. Abra **Revisar plano**. Registre o balanço do período, atualize as estratégias e escolha **Em 30 dias** ou uma data futura. Confira o conteúdo, marque a confirmação e registre a versão 2. Na tela **Hoje**, o lembrete anterior deve ter saído da lista.
3. Abra **Crianças → Lia Martins → Plano individual**. No **Histórico**, escolha a primeira versão e baixe seu PDF. Volte à versão atual. Alterações posteriores no nome, na escola ou no cadastro de metas preservam o conteúdo das versões registradas.
4. Retome a sessão em aberto de Lia. Selecione **Nomear objetos** e use **Detalhes da meta** para ler a estratégia vigente. As três metas da sessão continuam disponíveis para registrar tentativas, mesmo que o plano tenha apenas duas.
5. Para começar do zero, abra **Crianças → Caio Ramos → Criar plano**. Selecione uma meta e escreva sua estratégia. A prioridade e a data da próxima revisão são obrigatórias. As orientações para a família e a escola são opcionais. Confira o plano, altere um campo e confirme novamente antes de registrar. Uma meta sem tentativas aparece sem resultado.

## Regras de acompanhamento

- O registro exige atendimento ativo, consentimento simulado e ao menos uma meta ativa daquela criança. Metas inativas ou com o nome ou área alterados deixam de ser pré-selecionadas. É possível rever o plano antes da data prevista. O balanço é obrigatório a partir da segunda versão.
- A tela **Hoje** lista as revisões atrasadas, as do dia e as dos sete dias seguintes, da mais antiga à mais próxima. A lista usa a última versão por criança e o dia civil de São Paulo. Fichas arquivadas, pausadas, com alta ou sem consentimento saem da lista. O histórico continua disponível para consulta.
- A tela da versão atual calcula resultados a partir das sessões finalizadas do dia do registro até hoje, inclusive. Uma sessão finalizada no mesmo dia, antes do registro, também entra no cálculo. A associação usa o identificador da meta dentro da ficha. Sessões sem tentativas para essa meta ficam fora da comparação. Com duas ou mais sessões válidas, a variação usa a diferença entre os percentuais arredondados de acertos sem apoio na primeira e na última sessão, em pontos percentuais.
- As contagens são dinâmicas e ficam na área profissional. A profissional redige o balanço e decide as mudanças. O PDF mostra o texto registrado na versão selecionada, inclusive as duas orientações quando preenchidas. O portal da família continua recebendo apenas os dados da atividade aprovada. O plano completo não é enviado ao portal.
- A prioridade e cada orientação admitem 600 caracteres, a estratégia por meta admite 500 e o balanço admite 800. Fechar o editor com alterações pede confirmação para descartá-las. O armazenamento começa no registro da versão.

## Dados e verificação

A coleção opcional `carePlans` preserva a leitura das contas anteriores. A gravação aceita uma nova versão por vez e confere a sequência, a data e o conteúdo contra a ficha. O servidor restringe a obtenção do PDF à conta autenticada com revisão atual. A exportação privada traz as versões em `consultorio.json` e os PDFs em `planos/`. O limite do salvamento segue em 4 MiB, com reserva de 64 KiB ao incluir uma versão.

A prévia HTML usa armazenamento próprio da 0.9. No exemplo portátil, o plano começa na data da primeira sessão de Lia. Na conta local com login, **Usar exemplo fictício** registra o primeiro plano no dia de hoje, seguindo a mesma regra de qualquer inclusão. Para ver tentativas nessa conta, finalize uma sessão do ciclo. Use apenas dados fictícios.

Execute `npm ci`, `npm run build`, `npm run exemplos` e `npm test` em uma cópia limpa. Confira o arquivo `dist/exemplos/Plano_Individual_0.9.pdf`. Os testes cobrem histórico, restauração, isolamento de contas, limites de datas, seleção de metas, contagem por ciclo, respostas do portal, PDFs e exportação. A revisão usa um lembrete na tela do consultório. Integrações de calendário e disparos de mensagens ficam fora desta entrega.
