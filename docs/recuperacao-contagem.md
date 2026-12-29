# Recuperação da contagem • Fono infantil 1.5

Esta etapa cobre o teste de interrupção previsto no planejamento do piloto. O objetivo é preservar as tentativas das sessões individuais da titular durante uma falha de comunicação com o servidor local. Use apenas dados fictícios.

## Experimentar em um minuto

1. Abra `Fono_Infantil_1.5.html` e selecione **Meu consultório → Simular recuperação**. A simulação usa a primeira sessão individual em andamento que aceita contagem.
2. No exemplo inicial de Lia, confira **19** na sessão e **20** na cópia. Em **Nomear objetos**, os acertos passam de 6 para 7. Apoios e erros continuam iguais.
3. Use **Recuperar contagem**. A sessão reabre com 7 acertos sem apoio em 10 tentativas na primeira meta, ou 70%. **Desfazer** volta a 6 acertos em 9 tentativas.
4. Em **Equipe → Auditoria**, procure **Contagem de tentativas recuperada**. O histórico da prévia recomeça ao recarregar a página.

No HTML, a simulação acrescenta um acerto somente ao confirmar. Se todas as sessões estiverem finalizadas, inicie uma sessão de teste, faça um lançamento e volte ao perfil. A demonstração continua com armazenamento próprio no navegador.

## Quando a conexão cai

No [servidor local com login](../README.md#testar-o-consultório-com-login), mantenha a aba aberta e continue contando. Ao detectar uma falha de conexão, o aplicativo conserva a fila na aba e tenta reenviar após 3, 6, 12, 24 e 30 segundos. Voltar à aba ou recuperar a conexão de rede também pode disparar o reenvio. Há ainda o botão **Tentar de novo**. Ao ver **Salvo**, o servidor já confirmou a gravação.

| Aviso | Como agir |
| --- | --- |
| Preparando uma cópia | Aguarde. Fechar a aba agora pode perder os últimos toques. |
| Contagem guardada neste navegador | A cópia temporária contém os números e a sequência de toques. Mantenha a aba aberta se houver anotações ou outras alterações pendentes. |
| Cópia local indisponível | Confira o espaço e as permissões do navegador. Mantenha a aba aberta até salvar. |
| Acesso encerrado | Entre na conta original em outra aba do mesmo perfil de navegador e use **Retomar rascunho** na aba inicial. |
| Consultório atualizado em outra aba | Confira os dados atuais antes de recuperar. Guarde as demais alterações pendentes pelo botão **Baixar rascunho** se precisar consultá-las. Esse JSON abrange o consultório inteiro e deve ficar em local privado. |

## Se a aba foi fechada

1. Com o servidor novamente disponível, abra o mesmo endereço no mesmo perfil do navegador e entre na conta original. Use **Hoje → Conferir** ou **Meu consultório → Recuperar contagem**.
2. Confira a criança, a data da sessão e os valores por meta. Se houver várias cópias, escolha uma de cada vez. Confira se outra aba ainda está trabalhando na mesma sessão.
3. Selecione **Recuperar contagem** para substituir os valores da sessão pelos da cópia. Os números da cópia já incluem as tentativas anteriores. O sistema conserva as anotações salvas, a atividade da família e o histórico de versões. A sessão continua aberta, sem confirmar presença ou gerar cobrança.
4. Se os valores e os toques já estão salvos, a tela informa isso. Se a contagem divergir, a tela permite comparar e bloqueia a aplicação. Revise a sessão antes de remover a cópia.
5. Para desistir por enquanto, feche a janela. Para remover os dados locais da cópia escolhida, use **Descartar cópia → Confirmar descarte**. Isso mantém os dados do servidor.

A recuperação exige a mesma ficha ativa, consentimento, vínculo de horário, data, metas na mesma ordem e versão da evolução. Uma sessão finalizada fica protegida. Uma nova sessão interrompida pode ser recriada se o horário continuar disponível. Ações da equipe convidada continuam seguindo o fluxo de [rascunho da equipe](equipe.md).

## Armazenamento e limites

- A cópia temporária das contagens é separada por conta, aba e sessão. Contém identificadores, data da sessão, número de versões, sequência de toques e valores usados na comparação. Nomes, textos clínicos, atividades, anexos, senhas e credenciais ficam de fora.
- O navegador usa Web Crypto com AES-GCM e uma chave por consultório obtida após autenticação. A chave fica no banco e em memória no navegador. A cópia local fica cifrada. A recuperação requer que o servidor volte a funcionar. Uma pessoa com acesso à conta aberta pode visualizar o conteúdo.
- A aplicação remove a cópia após a confirmação do servidor e recusa recuperá-la após 24 horas. A limpeza de registros vencidos acontece na próxima leitura do armazenamento. O prazo é uma escolha para o piloto e ainda precisa de validação de privacidade.
- A cópia depende de espaço, permissão, suporte a Web Crypto e da conclusão da gravação local. Limpar os dados do navegador, usar outro perfil ou encerrar uma janela privativa pode impedir a recuperação. Abrir o aplicativo do zero ainda exige conexão.
- Os dados temporários do navegador ficam fora do ZIP do perfil e do backup do banco. O [backup local](backup-local.md) continua sem criptografia e contém as chaves do banco original. A restauração invalida essas chaves na nova base.
- A fila mantém o primeiro envio com o identificador original, inclusive se a resposta se perder. Toques consecutivos da mesma sessão que ainda não começaram a ser enviados podem seguir juntos. A auditoria registra gravações confirmadas e recuperações. A contagem de eventos de auditoria não equivale ao total de toques.

## Ensaio reproduzível

Execute `npm run build` e `node --test --test-concurrency=1 tests/counts*.test.mjs`. Os testes usam dados fictícios e diretórios temporários. O teste de interrupção desliga um servidor local de teste, faz 20 lançamentos em três metas e recria o acesso à cópia com um armazenamento de navegador simulado. Ao reiniciar o servidor, confere a recuperação e recusa uma segunda aplicação. Outros cenários incluem perda da resposta, conflito entre acessos, expiração, falta de espaço, cópia ilegível e retirada de consentimento.

Para o ensaio com pessoas, use duas janelas em perfis de navegador separados e a mesma conta de teste. Com uma sessão aberta, desligue apenas o servidor de teste, registre os toques e aguarde o aviso de cópia guardada. Reinicie o servidor e confira o reenvio. Repita fechando a aba depois do aviso e recuperando pela tela **Hoje**. Por fim, altere uma das metas da mesma sessão no segundo perfil antes da recuperação e confira o bloqueio. Registre tempo, pedidos de ajuda e qualquer divergência nos totais.

Ainda faltam a validação com profissionais, a revisão do prazo de guarda e as decisões de hospedagem, recuperação de conta e monitoramento.
