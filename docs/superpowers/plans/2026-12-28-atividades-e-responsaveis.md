# Fono infantil 0.8 • Material de apoio e acessos individuais

O planejamento da fase 2 prevê reutilizar atividades com imagens e áudio da profissional e acompanhar a participação de mais de um responsável. A versão 0.8 gera uma cópia da mesma atividade para cada destinatário selecionado, com endereços independentes. Um endereço único compartilhado por todos impediria separar os retornos sem um passo adicional de identificação.

## Roteiro de teste com a família fictícia de Lia

1. Em **Crianças → Lia Martins → Sessões**, abra **Atividade para casa** de uma sessão finalizada.
2. Abra **Biblioteca de atividades**, escolha **Caça às cores** e confira os quatro lápis e a descrição. Experimente editar a descrição da cópia e compare com a do modelo.
3. Para testar um modelo próprio, escolha **Novo modelo**, escreva orientações genéricas e acrescente uma ilustração sem identificação de pessoas. Forneça a descrição e confirme a inclusão. Se desejar, anexe uma orientação de voz curta da profissional. Ouça o áudio e confirme. Marque a revisão e salve.
4. Escolha Ana e João. Confira o material e a validade, marque a revisão e retire um contato. A revisão deve ser desmarcada. Recoloque o contato, revise outra vez e gere dois acessos.
5. Selecione João, abra a visão da família e confirme **Fizemos** com um comentário fictício. Ao voltar, confira a primeira abertura, a confirmação e o comentário. O acesso de Ana continua sem abertura. Confira a contagem **1 de 2 confirmações** na ficha.
6. Revogue o link de João. O comentário permanece no histórico e o link de Ana continua disponível. Retirar o consentimento, pausar, dar alta ou arquivar a ficha encerra os acessos ainda válidos. Remover um contato da ficha encerra o link dele. Restabelecer o cadastro não reativa links encerrados.

## Critérios e decisões

| Área | Comportamento |
| --- | --- |
| Acesso | Nenhum contato é selecionado automaticamente. A profissional escolhe responsáveis da ficha. A geração cria todos os acessos numa transação. A revisão é invalidada ao alterar a seleção, o conteúdo, o resumo ou a validade. |
| Abertura | O primeiro uso válido do link individual registra data e hora. Abrir para teste também conta. O endereço pode ser encaminhado, então o registro não confirma a identidade de quem viu a atividade. |
| Portal | Cada link exibe a atividade aprovada, os anexos, o resumo opcional, o primeiro nome da criança, a autoria, a validade e a confirmação daquele acesso. A lista de contatos e os comentários ficam na área profissional. |
| Histórico | O servidor preserva a atividade publicada por link. O HTML guarda uma cópia do conteúdo do compartilhamento atual, com estados individuais. Ao gerar outro, conserva os títulos, registros de abertura e retornos anteriores sem acumular os arquivos antigos. |
| Compatibilidade | A migração no servidor preserva os acessos da versão 0.7 sem atribuir destinatário ou abertura retroativamente. Faça backup com o servidor parado antes de atualizar. A prévia HTML usa armazenamento próprio por versão. |
| Revisão | Use apenas material fictício e a voz da profissional. Revise o conteúdo e quaisquer metadados de áudio antes de incluir um arquivo. A aplicação não identifica automaticamente pessoas ou informações clínicas. |

## Limites locais

- Cada atividade ou modelo admite uma imagem e um áudio opcionais. O navegador converte a imagem JPG, PNG ou WebP de até 12 MiB e 32 megapixels para JPEG com lado máximo de 900 px e até 120 KiB. O texto alternativo é obrigatório e tem até 160 caracteres.
- A gravação de voz depende de suporte e permissão do navegador. O limite da gravação é 20 segundos. É possível anexar áudio de até 220 KiB em MP3, M4A, Ogg, WAV ou WebM. A reprodução depende dos formatos aceitos no dispositivo. Não há reprodução automática.
- O consultório local continua com limite de 4 MiB por salvamento. A interface reserva 64 KiB para edições ao acrescentar anexos. As cópias de mídia em modelos e sessões ocupam espaço. Os arquivos entram na exportação privada de dados. O armazenamento do navegador pode ter uma cota menor.
- O HTML simula os acessos na própria aba. Os endereços da versão com servidor funcionam no computador local. A 0.8 não oferece hospedagem pública nem envio automático por WhatsApp.

## Verificação

Em uma cópia limpa, executar `npm ci`, `npm run build`, `npm run exemplos` e `npm test`. Os testes cobrem o formato dos anexos, cópias independentes, cancelamento da gravação com microfone simulado, estados e retornos por destinatário, migração, concorrência de emissões e separação entre contas. Para validar permissões e reprodução em hardware, usar o navegador de destino com uma orientação fictícia.
