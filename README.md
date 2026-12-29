# Fono infantil • Piloto local 1.5

O sistema reúne agenda, ficha, prontuário, plano individual, sessão, relatórios de evolução, atividades para casa e financeiro para fonoaudiólogos infantis autônomos e pequenos consultórios. O painel segue o [Fern Vitals](https://templates.dellanio.com/?t=fern-vitals) e mantém o modelo A, com as metas na mesma lista. O nome é provisório. Use somente casos fictícios.

## Experimentar sem instalação

No repositório, use `npm ci` e `npm run build` para gerar a prévia na pasta `dist/`. No pacote pronto, abra `Fono_Infantil_1.5.html` diretamente no navegador. Se o visualizador de arquivos bloquear a interação, baixe o HTML e use um navegador atualizado. Esta prévia funciona sem instalar nada. Não pede conta. As alterações ficam nesse navegador se ele permitir o armazenamento local. Uma cópia nova do HTML não leva as alterações com ela.

### Escolher o tema

Clique no ícone de paleta ao lado do avatar ou abra **Meu consultório → Aparência**. Escolha **Jardim de menta**, **Céu de lavanda** ou **Sol de pêssego**. A preferência fica no navegador. As cores dos documentos emitidos permanecem as mesmas.

### Recuperação de contagem na versão 1.5

1. No HTML, abra **Meu consultório → Simular recuperação**. Confira o exemplo de Lia com 19 tentativas na sessão e 20 na cópia.
2. Selecione **Recuperar contagem**. A primeira meta passa a 70% de acertos sem apoio. Use **Desfazer** para voltar à contagem anterior.
3. Na versão com login, a sessão individual da titular tenta reenviar as alterações após falhas de conexão. Se a aba fechar depois da confirmação de cópia local, reabra no mesmo navegador e use **Hoje → Conferir**. Verifique as tentativas por meta antes de recuperar.

A cópia temporária no navegador cobre a contagem por até 24 horas. Mantenha a aba aberta para preservar anotações e outras mudanças pendentes. Consulte os [limites e o roteiro de interrupção](docs/recuperacao-contagem.md).

### Auditoria na versão 1.4

1. Como titular, abra **Equipe → Auditoria** ou **Meu consultório → Auditoria**. Pelo botão **Auditoria** no prontuário, a lista já vem filtrada pela criança.
2. Em **Área**, escolha **Família** e use **Aplicar filtros**. Abra um registro para ver o horário e a referência do link. Compare a criação, a primeira abertura e o retorno da família.
3. Use **Exportar CSV** e confira a quantidade antes de **Baixar CSV**. Os nomes ficam de fora por padrão.

O HTML mostra uma simulação que recomeça ao recarregar a página. No servidor local, o histórico permanece no banco e começa com as operações da versão 1.4. O [guia de auditoria](docs/auditoria.md) explica quais ações aparecem, como testar o isolamento entre contas e o que falta validar antes de usar dados reais.

### Equipe e agenda por profissional na versão 1.3

1. No HTML, abra **Equipe**. Confira os dois atendimentos das 9h e filtre por profissional.
2. Em **Ver como**, escolha **Profissional · Beatriz Lima**. Selecione **Atender** no horário de Caio. Registre tentativas, salve o rascunho, retome a sessão e revise a evolução antes de finalizar.
3. Troque para **Recepção · Clara Souza**. Confira a presença e agende um horário. A recepção não pode abrir a evolução, o prontuário ou o financeiro do consultório compartilhado.
4. Volte à titular e abra **Pessoas e acessos** para experimentar convites e revogações.

No HTML, a equipe usa uma cópia da agenda que se perde ao recarregar a página. Para testar o compartilhamento com contas independentes, use o servidor local e siga o [guia da equipe](docs/equipe.md). Os convites usam códigos de uso único com validade de 48 horas e entrega manual.

### Assinatura de PDFs na versão 1.2

1. No HTML, abra **Hoje → Revisões de planos → Lia Martins → Assinatura**. O mesmo recurso aparece nos relatórios emitidos, nos recibos e no prontuário completo.
2. Selecione **Baixar prévia**, leia o PDF e confira a versão. Marque a revisão e escolha **Simular assinatura**. O HTML identifica todas as páginas como simulação e dispensa certificado e senha.
3. Escolha **Baixar simulação**. Use **Conferir arquivo** para comparar o PDF com a cópia desta aba. O navegador faz a comparação localmente. Ao recarregar, o histórico de simulações é apagado.

O servidor local aceita um certificado A1 de teste por instalação, vinculado a uma conta. A profissional aprova cada via. Os PDFs assinados permanecem no histórico e no ZIP da conta. O botão comum de PDF continua gerando uma cópia sem assinatura. Consulte o [guia de assinatura, configuração e validação](docs/assinatura-digital.md).

### Google Agenda na versão 1.1

1. Na prévia HTML, abra **Agenda → Google Agenda → Iniciar simulação**. Escolha **Ocupado** ou **Atendimento**. A prévia simula o calendário no navegador e não se conecta a uma conta Google.
2. Use **Conferir alterações**. A primeira conferência do exemplo original mostra sete horários para enviar e um compromisso externo às 12h30. Marque a revisão e escolha **Confirmar sincronização**.
3. Selecione **Simular mudança no Google**. Confira o horário original e a nova data, confirme e abra o dia indicado na agenda. Na simulação seguinte, confira um cancelamento. A simulação dura até recarregar o HTML. Os horários locais confirmados persistem se o navegador permitir.
4. Para remarcar no consultório, escolha **Remarcar** em um agendamento sem sessão iniciada. O sistema preserva o horário cancelado e cria o novo. Os conflitos aparecem na conferência e ficam fora da sincronização.

A conexão com uma conta Google de teste exige o servidor local configurado. A sincronização é manual, cobre a agenda principal por 30 dias a partir de hoje e usa o horário de São Paulo. A profissional revisa cada lote. Novos compromissos pessoais aparecem como ocupados. Consulte o [guia de configuração e validação do Google Agenda](docs/google-agenda.md).

### Importação e prontuário na versão 1.0

1. Abra **Crianças → Importar fichas → Testar com exemplo**. Confira as duas fichas e as três anotações. Abra cada nome para revisar os dados, marque a conferência e escolha **Confirmar importação**. O cadastro começa com consentimento pendente.
2. Abra o prontuário de **Bruna Lima** no resultado. Veja as duas anotações, busque “figuras” e experimente o filtro **Histórico importado**. Use **Importar histórico** para acrescentar registros à ficha. Nome e nascimento devem coincidir em todas as linhas. Se alguma linha tiver erro, nenhuma será salva.
3. Em **Crianças → Lia Martins → Prontuário**, consulte sessões, agenda, planos e histórico. Selecione **Prontuário em PDF**, verifique a identidade e confirme em **Baixar prontuário**. A cópia interna de uma criança inclui anotações privadas, rascunhos e correções, mesmo quando há um filtro na tela. Os anexos são identificados em texto e o financeiro fica de fora. Para entregar um resumo à família, escola ou médico, use **Relatórios**.

Cada tela de importação permite baixar modelos em XLSX ou CSV e colar dados com cabeçalho. Aceita até 1 MiB e 1.000 linhas de dados. O histórico importado é permanente e não altera as contagens de tentativas, presenças ou cobranças. Use apenas dados fictícios. Consulte o [guia das colunas e das verificações](docs/superpowers/plans/2026-12-28-importacao-prontuario.md).

### Plano individual na versão 0.9

1. Em **Hoje → Revisões de planos → Lia Martins**, acompanhe as tentativas por meta nas oito sessões finalizadas da prévia HTML. Compare os acertos sem apoio da primeira e da última sessão. O painel avisa sobre revisões com sete dias de antecedência e mantém as atrasadas em destaque.
2. Escolha **Revisar plano**, escreva o balanço, ajuste as estratégias e defina a próxima data. Marque a conferência e registre a nova versão. Abra o **Histórico** para consultar uma versão anterior e use **Baixar PDF** para guardar a via selecionada.
3. Em **Crianças → Caio Ramos → Criar plano**, defina a prioridade, selecione metas ativas e descreva uma estratégia para cada uma. As orientações à família e à escola entram no PDF se preenchidas. Ficam fora do portal da família.
4. Na sessão em aberto de Lia, use **Detalhes da meta** para consultar a estratégia de **Nomear objetos**. A lista de metas da sessão permanece completa.

Consulte o [roteiro da 0.9 e as regras do plano individual](docs/superpowers/plans/2026-12-28-plano-individual.md). A conta local com login registra o plano de demonstração na data de inclusão do exemplo.

### Atividades e acessos da versão 0.8

- **Atividades com material de apoio.** Em **Crianças → Lia Martins → Sessões**, abra **Atividade para casa** de uma sessão finalizada. Escolha **Biblioteca de atividades → Caça às cores** para experimentar a cartela ilustrada. Tanto o modelo próprio quanto a atividade individual podem levar uma imagem com descrição e uma orientação em áudio da profissional.
- **Gravação opcional.** Em navegadores compatíveis, **Gravar voz** permite registrar até 20 segundos após autorizar o microfone. Ouça e confirme o anexo. Também é possível carregar um arquivo de até 220 KiB. Use apenas ilustrações e a voz da profissional. Não use dados, fotos ou gravações de crianças.
- **Acessos individuais.** Marque Ana e João em **Quem vai receber?**, confira os destinatários e o material e escolha **Gerar 2 links de teste**. Selecione João, abra **Ver como família** e confirme **Fizemos**. Ao voltar, confira a primeira abertura e o retorno de cada link. A ficha mostra quantos acessos ativos já tiveram confirmação. É possível revogar apenas um deles.

O sistema registra qual endereço foi aberto. Qualquer pessoa com o endereço pode usá-lo, inclusive a profissional durante um teste. Consulte o [roteiro da 0.8 e os limites de arquivos](docs/superpowers/plans/2026-12-28-atividades-e-responsaveis.md).

### Evolução, biblioteca e agenda

1. Abra **Crianças → Lia Martins → Evolução por meta**. Escolha uma meta e filtre pelo histórico completo, últimos 30 ou 90 dias ou período personalizado. Selecione uma data no gráfico ou use as setas. A linha contínua com círculos indica acertos sem apoio. A tracejada com losangos indica acertos com apoio. **Ver tabela** apresenta os números por sessão finalizada.
2. Na mesma ficha, abra **Sessões → Atividade para casa** de uma sessão finalizada. Em **Biblioteca de atividades**, procure “historia”, aplique **História em dupla** e adapte a cópia. Para criar um modelo reutilizável, escolha **Novo modelo** e escreva orientações gerais, sem nomes nem informações clínicas. O consultório dispõe de quatro exemplos e pode editar ou excluir seus próprios modelos.
3. Marque **Incluir resumo da sessão para a família**. Edite a sugestão baseada na atividade e nas orientações aos responsáveis. Selecione os contatos. Revise a prévia e marque a confirmação antes de gerar o link. Alterar o texto exige nova revisão. O resumo é opcional, tem limite de 700 caracteres e fica fora dos modelos reutilizáveis. Sair sem gerar o link descarta o rascunho do resumo.
4. Em **Agenda → Próxima semana**, escolha **Lembrete** no horário de Lia. Selecione o responsável e confira a mensagem. Use **Copiar texto** para testar sem sair do piloto. O exemplo tem os telefones em branco. Com um número brasileiro válido com DDD e após confirmar a revisão, **Abrir WhatsApp** repassa o número e o texto ao serviço externo. O envio depende da pessoa que opera o aplicativo. Não envie os dados de demonstração.

### Cadastro clínico

1. Em **Crianças**, abra Lia Martins e escolha **Editar ficha**. Use os campos de queixa, diagnóstico ou hipótese e observações internas. O responsável principal pode ser diferente da pessoa que deu o consentimento. As observações privadas de cada contato ficam na ficha. Escolha outro responsável principal antes de remover o atual.
2. Em **Anamnese**, preencha as seções disponíveis e salve parcialmente. Os campos da anamnese, telefones, e-mails e notas privadas não são inseridos automaticamente nos relatórios.
3. Para testar uma pausa, alta ou arquivamento, use uma nova criança sem sessões ou horários pendentes. Os atendimentos em aberto, presenças sem evolução e agendamentos precisam ser resolvidos antes. Fichas inativas preservam o histórico e os relatórios. A interrupção revoga os links ativos. A restauração pela lista **Arquivadas** mantém a situação clínica anterior. Se necessário, altere a situação para ativa e gere um novo link.
4. Contas antigas sem uma indicação de contato principal usam o primeiro responsável cadastrado até que a profissional confirme a escolha. O sistema não inventa datas de cadastro anteriores.

### Relatórios personalizados

Em **Relatórios**, selecione a criança, o período e o destinatário. A conclusão é um rascunho editável calculado com os dados do período. Os três modelos permitem identificar o destinatário, escrever orientações, selecionar trechos das sessões finalizadas e incluir o logotipo do perfil. As opções começam desmarcadas.

| Modelo | Identificação opcional | Trechos disponíveis | Texto complementar |
| --- | --- | --- | --- |
| Família | Nome e parentesco do principal | Atividade e orientação à família | Para fazer em casa |
| Escola | Nome da escola | Atividade | Estratégias em sala |
| Médico | Diagnóstico ou hipótese | Atividade, resposta e próximo atendimento | Plano de acompanhamento |

O relatório para a escola omite o nascimento. Todos os modelos trazem o nome da criança, a profissional, o período, os indicadores das metas, as sessões e as faltas. Revise o texto livre e os trechos na íntegra, pois podem conter informações pessoais. Use **Conferir conteúdo**, marque a revisão e emita. **Revisar** mantém a via anterior e exige nova seleção dos dados opcionais. Os rascunhos de cada período, criança e destinatário ficam separados enquanto a tela está aberta. Sair da tela descarta o texto ainda não emitido.

### Atividade da família

1. Em **Hoje**, abra **Atividade para casa** na sessão de Lia. A atividade também está disponível na sessão e na ficha, com os dados de cada atendimento.
2. Confira o título, as instruções e a frequência. Escolha o prazo e um responsável, marque a revisão dos destinatários e do conteúdo e selecione **Gerar link de teste**.
3. Use **Ver como família**. Comente, toque em **Fizemos** e use **Voltar**. Confira o retorno na ficha. Depois, use **Revogar link** e confira o histórico. Essa simulação fica no mesmo navegador. Para testar um acesso separado, siga a seção do servidor.

### Relatórios, cobranças e recibos

1. Antes de concluir a sessão de hoje, abra **Relatórios** e mantenha Lia Martins, **Família** e o período de 90 dias. Confira as oito sessões e as 153 tentativas. Em **Nomear objetos**, 31 acertos sem apoio em 69 tentativas resultam em 45%. A primeira sessão teve 22% e a última, 63%. As faltas aparecem separadamente.
2. Edite a conclusão, marque a revisão e selecione **Emitir versão 1**. Use **Baixar PDF** para obter a via emitida. **Revisar** prepara outra versão. A sequência vale para a mesma criança, período e destinatário. Use `npm run exemplos` para gerar as três amostras de relatório, um plano individual, um recibo, um prontuário e os modelos de importação em `dist/exemplos/`.
3. Em **Financeiro**, observe o pacote de dez sessões. Oito já foram utilizadas. Dos R$ 1.200,00 contratados, R$ 600,00 foram recebidos. **Recibo 0001 · PDF** baixa a via desse pagamento parcial. Para simular a quitação, escolha **Registrar pagamento**, mantenha R$ 600,00 e clique em **Registrar e emitir recibo**. O valor a receber cai para zero e o recibo 0002 fica disponível.
4. Em **Nova cobrança**, escolha avulso, pacote ou mensalidade. A data de cada sessão deve estar dentro do período contratado. A mensalidade tem quantidade definida e exige data final. O número da cobrança diferencia pacotes parecidos. Confira os valores e vínculos antes de confirmar, pois o piloto ainda não faz estorno.
5. Em **Meu consultório** (avatar no topo ou **Perfil** no computador), escolha **Exportar dados e PDFs**. O ZIP inclui `consultorio.json` com os dados da conta e os PDFs das versões de planos, relatórios e recibos. Na versão com servidor, quando há compartilhamentos, o ZIP traz também `familia.json` com o histórico e os retornos, sem as chaves dos links. Guarde a cópia em local privado. As credenciais de acesso ficam fora da exportação. A cópia serve para consulta e ainda não pode ser reimportada.

### Sessão, família e agenda

1. Em **Hoje**, toque em **Retomar** ao lado de Lia Martins. É o exemplo com duas pessoas responsáveis pela criança e com horários reservados em quatro semanas.
2. Toque em **Acerto** na meta **Nomear objetos**. O total passa de 19 para 20 e o indicador passa de 67% para 70%. Use **Desfazer** ou o botão de menos para corrigir. As teclas 1, 2 e 3 contam acerto, apoio e erro na meta selecionada. Ctrl + Z desfaz.
3. Em **Revisar evolução**, confira 70%, 50% e 50%. Edite o texto e escolha **Finalizar evolução**. A agenda registra presença. Se houver apenas uma cobrança válida com saldo, ela vem selecionada. No exemplo, o saldo passará de duas sessões para uma. Para decidir depois, escolha **Vincular depois** antes de finalizar e acesse **Financeiro → Sessões sem cobrança → Vincular**. A pendência não impede a emissão de relatório. Em uma correção, o histórico preserva a versão anterior e a identificação profissional do fechamento.
4. Em **Atividade para casa**, escolha o responsável, revise e gere o acesso de teste e use **Ver como família**. A confirmação **Fizemos** e o comentário aparecem na ficha. Nenhuma mensagem é enviada, e o acesso não abre em outro dispositivo.
5. No exemplo de Bento Costa, entre na ficha e observe que **Iniciar sessão** está indisponível. Preencha **Registrar consentimento** com dados de teste e salve. Agora é possível iniciar o atendimento.
6. Em **Agenda**, escolha **Presença** para Caio Ramos. Selecione **Falta justificada** e salve. Use **Agendar reposição** e escolha um horário posterior livre. O horário original só passa a **Reposta** quando a reposição recebe presença manual ou sua evolução é finalizada. A presença manual deixa a evolução pendente.
7. Para repetir o roteiro na prévia, use **Meu consultório → Restaurar exemplo**. A confirmação substitui as alterações locais da prévia 1.5.

## Testar o consultório com login

O servidor e o arquivo portátil têm armazenamentos separados. O servidor começa vazio. Para usar o login, abra um terminal na raiz do projeto com Node.js 24.24 e npm e execute os comandos abaixo. A primeira instalação precisa baixar as dependências.

```sh
npm ci
npm run build
npm start
```

Abra [o consultório local](http://127.0.0.1:3210/) no computador que executa o servidor. Escolha **Criar conta de teste**, use um e-mail fictício e uma senha exclusiva com pelo menos dez caracteres. Preencha o perfil e selecione **Usar exemplo fictício** ou cadastre uma criança. Para testar outra conta, saia em **Perfil** ou abra outro perfil de navegador. A nova conta começa sem fichas. Abas do mesmo navegador compartilham o login.

- Para parar, use Ctrl + C. Ao executar `npm start` de novo, os dados permanecem em `data/` no computador. Evite iniciar duas instâncias sobre o mesmo diretório.
- Para testar o código, execute `npm test` em Linux com OpenSSL 3. O comando opcional `npm run exemplo:assinatura` gera um ZIP de teste com um relatório assinado por certificado autoassinado temporário. O comando usa bancos temporários separados. O comando `npm run dev` abre somente a demonstração de interface. O HTML portátil é recriado em `dist/` a cada compilação.
- O botão de retorno na sessão leva a **Hoje**. Uma abertura sem lançamentos não cria uma evolução pendente. A sessão é salva a partir do primeiro lançamento, anotação ou edição da atividade. A ficha com um único horário disponível no dia utiliza esse horário. Se houver mais de um, escolha na agenda.
- A versão com servidor envia as gravações em ordem e tenta novamente após falhas de conexão. Em caso de conflito, confira a cópia da contagem. Para preservar outras mudanças, baixe o rascunho para consulta antes de recarregar. O JSON não é importado automaticamente.

### Portal no servidor local

1. Na conta de teste com o exemplo de Lia, abra **Hoje → Atividade para casa**. Revise o texto que o responsável verá e escolha a validade de 1, 3, 7 ou 14 dias. Escolha o responsável, aguarde o salvamento e marque a revisão. Use **Gerar link local**. Se escolher vários contatos, o botão indica a quantidade de links. Selecione cada contato para abrir ou copiar o endereço correspondente.
2. Use **Abrir como família** ou **Copiar mensagem**. Para um teste independente, cole apenas o endereço completo em outro navegador no mesmo computador. Não envie a mensagem. O endereço aponta para a máquina que executa o servidor. Quem tiver esse link poderá consultar a atividade e responder durante a validade.
3. Confirme com **Fizemos**, com ou sem comentário. O responsável pode atualizar o comentário sem ler o texto anterior. A tela da família mostra o primeiro nome da criança, a identificação da profissional, a atividade, o resumo se aprovado, o prazo e o estado da confirmação. Evite incluir conteúdo privado no texto livre.
4. De volta ao consultório, use **Atualizar** ou aguarde a atualização automática da aba visível. A resposta aparece na ficha. Revogue o link e abra o endereço antigo para conferir a mensagem de acesso indisponível. A revogação preserva o retorno já recebido. A retirada do consentimento no cadastro também desativa os acessos.
5. O endereço só pode ser copiado na aba que o gerou, antes de recarregá-la. Para gerar outra rodada de links, revogue os acessos ativos da atividade ou aguarde a expiração. A página da família limpa o código da barra de endereços. Para reabrir a atividade, use novamente o endereço completo original ainda válido.

### Recuperar uma cópia de teste

Consulte o [guia de backup e restauração](docs/backup-local.md). O backup de todas as contas é manual, sem criptografia, e requer o servidor parado. Restaure em uma pasta nova. A restauração preserva as respostas e invalida logins, links da família, convites e acessos da equipe somente na cópia restaurada.

## Limites do piloto

O servidor fica no computador local e usa PostgreSQL incorporado por PGlite. O banco é separado por conta, com uma linha de dados clínicos por consultório e vias assinadas em tabela própria. Há um limite de 4 MiB por pedido de salvamento, incluindo a ficha, o histórico, os anexos, os modelos e o logotipo. Se o navegador não puder salvar, aparecerá **Só nesta aba**. Exporte os dados antes de fechar. O servidor local não fornece hospedagem, verificação de e-mail, recuperação de senha nem backup gerenciado. O navegador pode excluir os dados da prévia. A prévia 1.5 usa armazenamento próprio e não importa as alterações de prévias anteriores. Faça uma cópia com o servidor parado antes de abrir um banco anterior na nova versão. Evoluções finalizadas sem cobrança aparecem como pendências para vinculação manual.

Use uma conta de teste para o Google Agenda. Ao confirmar a sincronização no servidor, os eventos são gravados na conta Google conectada. Não use dados de pacientes. O consentimento é simulado. O portal do servidor aceita acessos locais. A prévia HTML simula o portal no próprio navegador. Não há endereço público. O lembrete da agenda pode abrir o WhatsApp sob comando da profissional. Ele não inclui o link local da atividade. Os documentos são demonstrativos, sem valor clínico ou fiscal. A assinatura é experimental e ainda requer validação externa com certificado ICP-Brasil. Não há pagamento real, emissão fiscal ou envio automático. Os PDFs usam fontes locais com caracteres latinos. Caracteres ausentes, como alguns emojis, aparecem como ponto de interrogação.

## Referências

- [Recuperação de contagem](docs/recuperacao-contagem.md)
- [Auditoria do consultório](docs/auditoria.md)
- [Equipe, permissões e agenda por profissional](docs/equipe.md)
- [Assinatura digital e histórico de vias](docs/assinatura-digital.md)
- [Google Agenda e sincronização manual](docs/google-agenda.md)
- [Importação de fichas e prontuário individual](docs/superpowers/plans/2026-12-28-importacao-prontuario.md)
- [Plano individual e revisões](docs/superpowers/plans/2026-12-28-plano-individual.md)
- [Temas, contraste e navegação](docs/temas.md)
- [Evolução, atividades, resumo e lembretes](docs/superpowers/plans/2026-12-28-evolucao-atividades.md)
- [Cadastro e relatórios](docs/superpowers/plans/2026-12-27-cadastro-relatorios.md)
- [Backup e restauração local](docs/backup-local.md)
- [Licença proprietária](LICENSE)
- [Licença das fontes Manrope](src/fonts/OFL.txt)

O HTML inclui avisos de licença das bibliotecas de interface, geração de PDFs, compactação e tipografia. A família tipográfica Manrope usa SIL OFL 1.1. As dependências do servidor são instaladas pelo npm com as versões do arquivo de travamento.
