# Backup e restauração do piloto local

O backup guarda **todas as contas do servidor** no computador, incluindo fichas, evoluções, documentos, lançamentos financeiros, atividades, respostas e dados de autenticação. Ele usa os arquivos do PostgreSQL incorporado ao aplicativo. A exportação em ZIP no perfil serve para consultar os dados e PDFs de uma conta. O HTML independente guarda as alterações no navegador, fora do banco do servidor.

Use somente dados fictícios. A cópia fica **sem criptografia**. Mantenha o original, o backup e a pasta de restauração em local privado. A pasta `backups/` já está excluída do Git. A cópia na mesma unidade permite testar a recuperação, mas será perdida se essa unidade falhar.

A partir da versão 1.2, o backup inclui as vias assinadas. A restauração confere o SHA-256 dos PDFs e preserva os arquivos originais. Mantenha o arquivo do certificado A1 fora do projeto, de `data/` e da pasta de backup. A senha e a chave privada ficam fora do banco. O certificado público integra cada via assinada.

A partir da versão 1.3, a restauração encerra os vínculos da equipe e invalida convites pendentes apenas na cópia restaurada. Horários, rascunhos e autoria das evoluções permanecem no consultório. Confira [como resolver pendências e convidar novamente](equipe.md) antes de retomar os atendimentos.

A partir da versão 1.4, o backup inclui o [histórico de auditoria](auditoria.md). Na cópia restaurada, o sistema acrescenta um registro de restauração por consultório e registra as revogações dos links de família que ainda estavam habilitados. O ZIP do perfil e o CSV da auditoria têm finalidades distintas e nenhum substitui o backup.

Na versão 1.5, o banco pode guardar chaves usadas para as [cópias temporárias de contagem](recuperacao-contagem.md). A restauração elimina essas chaves na base restaurada. Resolva as contagens pendentes no consultório original antes de migrar. Os toques que existem apenas no navegador não fazem parte do backup.

## Criar uma cópia

1. Na versão com servidor, aguarde a indicação de que as alterações foram salvas. Pare o servidor com Ctrl + C e aguarde o encerramento completo. Mantenha-o parado durante a operação.
2. Abra o terminal na pasta `sistema-fono` com as dependências instaladas. Na primeira vez, execute `mkdir backups`.
3. Escolha um nome novo para a cópia e execute o comando abaixo.

```sh
node scripts/backup.mjs criar backups/teste-01
```

A origem é a pasta `data/` do projeto. O comando copia o banco e compara o conteúdo das duas pastas. Preserve juntos o arquivo `manifesto.json` e a pasta `banco/` criados dentro de `backups/teste-01`. Se o script informar que há um banco em uso, confira o encerramento do servidor. Evite apagar o marcador `postmaster.pid` manualmente.

## Restaurar em outra pasta

Use a mesma versão do projeto e das dependências. Restaure apenas cópias confiáveis. A verificação de integridade detecta diferenças em relação ao manifesto. Ela não identifica quem produziu o backup.

```sh
node scripts/backup.mjs restaurar backups/teste-01 backups/restaurado-01
```

A pasta de destino deve ser nova, fora de qualquer banco existente. O comando verifica a cópia, abre o banco restaurado, valida os consultórios e o fecha. Somente na cópia restaurada, encerra as sessões de login e revoga os links da família. Mantém o cadastro das contas e os comentários recebidos. Para usar os acessos na cópia, é necessário entrar novamente e emitir novos links.

O comando `npm start` continua usando o banco original em `data/`. O piloto não substitui automaticamente o banco em uso nem agenda cópias.

## Repetir a verificação

```sh
node --test --test-concurrency=1 tests/backup.test.mjs tests/team-api.test.mjs
```

O teste de backup cria um banco temporário com uma conta fictícia, relatório com via assinada, recibo e retorno da família. Depois da restauração, confere o login, compara os dados e os bytes assinados, verifica o bloqueio dos acessos antigos e reabre o banco original para confirmar que os acessos dele continuam válidos. Também verifica a recusa de um backup alterado e a proteção contra sobrescrita.
