# Fono infantil 0.7 • Evolução por meta e participação da família

O planejamento organiza o piloto por fases. Este recorte da fase 2 amplia o acompanhamento entre atendimentos, preserva o registro de tentativas do modelo A e mantém os três temas. Os modelos de relatório da versão 0.6 continuam disponíveis.

## Critérios de aceitação

| Fluxo | Comportamento esperado | Verificação no exemplo de Lia |
| --- | --- | --- |
| Ficha | Separar acertos com e sem apoio por sessão, meta e intervalo. Oferecer tabela e navegação por teclado. | Em **Nomear objetos**, antes de concluir a sessão de hoje, a oitava sessão mostra 5 sem apoio, 2 com apoio e 1 erro em 8 tentativas. |
| Biblioteca | Buscar exemplos e criar, editar, excluir e copiar modelos do consultório. | Buscar “historia” encontra **História em dupla**. Editar a cópia da atividade preserva o modelo. |
| Família | Oferecer resumo opcional da sessão finalizada. Cada edição exige nova revisão. | Em uma sessão passada, adaptar o resumo, revisar e conferir o resultado na visão da família. Revogar o acesso e gerar outro sem o resumo. |
| Agenda | Preparar um lembrete para um único responsável por vez. | Na próxima semana, escolher o horário de Lia e trocar de responsável. Sem telefone, a ação disponível é copiar o texto. |

## Dados e limites

- A série usa os identificadores da criança e da meta. Cada percentual divide a contagem da categoria pelo total de tentativas da meta naquela sessão, incluindo os erros. O arredondamento é independente. Sessões em aberto, em correção ou sem tentativas para a meta ficam fora do gráfico. A agenda e a primeira finalização ordenam os atendimentos do mesmo dia, em sincronia com os relatórios.
- A biblioteca própria fica em `activityTemplates` na conta. Contas anteriores podem omitir esse campo. Um modelo contém apenas identificador, título, instruções e frequência. A profissional precisa revisar o texto livre. O sistema não detecta nomes dentro dele. A busca de atividades anteriores continua restrita à criança atendida.
- O resumo parte somente da data, da atividade realizada e da orientação aos responsáveis. Se os campos estiverem vazios ou o texto ultrapassar 700 caracteres, a profissional escreve uma versão curta. O sistema não corta instruções. Sair antes de gerar o link descarta o rascunho do resumo.
- O servidor confere a versão do consultório, a situação da ficha e o consentimento. Para incluir um resumo, confere também o encerramento da sessão, o tamanho do texto e a confirmação de revisão. O conteúdo aprovado acompanha a cópia da atividade no link. Os links existentes mantêm o texto original. O histórico do servidor aparece na exportação privada da conta.
- A agenda usa o horário de São Paulo. O botão de lembrete só aparece em horários futuros agendados, ainda sem sessão, para ficha ativa com consentimento. A abertura do WhatsApp exige revisar texto e número brasileiro com DDD. O botão abre uma conversa externa com o texto preenchido. A profissional decide sobre o envio no aplicativo. O sistema não marca presença nem registra entrega ou leitura a partir dessa ação.

## Validação e continuidade

Executar `npm ci`, `npm run build`, `npm test` e `npm run exemplos`. Conferir os fluxos acima no HTML portátil com dados fictícios e no servidor local com contas de teste. Preservar a separação entre a atividade de uma criança, o modelo genérico e o histórico da família.

A biblioteca desta versão é textual. Imagens, áudio, acessos individuais para vários responsáveis, acompanhamento de abertura e mensagens automáticas ficam para etapas posteriores. A versão 0.7 continua um piloto local com dados fictícios.
