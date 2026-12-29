# Assinatura de PDFs • Piloto local 1.2

Use somente dados fictícios e credenciais de teste. O HTML independente permite ensaiar o fluxo sem inserir senha. No servidor local, a assinatura com certificado em arquivo é opcional. Os documentos continuam com a identificação de demonstração.

## Experimentar com um PDF de exemplo

Com Node.js 24, npm e OpenSSL 3 em Linux, execute `npm ci` e `npm run exemplo:assinatura`. Extraia `dist/exemplos/Exemplo_Assinatura_1.2.zip` em uma pasta nova. Abra o relatório fictício no leitor de PDF e consulte as propriedades da assinatura. O certificado de teste é autoassinado e tem validade de sete dias. É esperado que o leitor não reconheça o emissor. A chave temporária e o arquivo PKCS#12 são removidos ao fim da execução.

Com Poppler instalado, use estes comandos na pasta extraída para comparar o arquivo e inspecionar a assinatura.

```sh
sha256sum -c SHA256SUMS.txt
pdfsig Relatorio_Exemplo_Assinado_1.2.pdf
```

A comparação com o arquivo de somas detecta mudanças nos bytes. O leitor verifica a assinatura e apresenta separadamente a confiança no certificado. Use uma cópia intacta e evite imprimir o arquivo para gerar outro PDF.

## Configurar o servidor de teste

1. Siga o [roteiro de login](../README.md#testar-o-consultório-com-login). Crie a conta local antes de habilitar a assinatura. O piloto não verifica o endereço por e-mail. Anote o nome exato da profissional fictícia e o CRFa cadastrado. Encerre o servidor com Ctrl + C. Faça [backup](backup-local.md) antes de migrar um banco anterior.
2. Use OpenSSL 3 no caminho de execução do Node.js. O ambiente testado foi Linux com OpenSSL 3.5. Prepare um certificado de pessoa física de teste com o mesmo nome no campo CN. O arquivo PKCS#12 (.p12 ou .pfx) deve conter um certificado de titular e uma chave privada cifrada, com senha, proteção de integridade e até 1 MiB. Formatos antigos não suportados pelo OpenSSL instalado podem ser recusados. Não há suporte a A3, cartão, token físico ou assinatura remota.
3. Guarde o arquivo em diretório privado fora do projeto, do banco e dos backups. Use caminho absoluto para o arquivo original, sem link simbólico. Mantenha a leitura restrita ao usuário local do servidor. Evite pastas compartilhadas ou sincronizadas.
4. Preencha os dois campos abaixo na cópia local `.env`, preservando outras configurações existentes. Substitua os exemplos pelo caminho e e-mail da conta de teste. Deixe a senha fora do arquivo, do histórico do terminal e do repositório.

```dotenv
FONO_SIGNING_ACCOUNT=profissional@example.invalid
FONO_SIGNING_P12=/home/usuario/credenciais/teste.p12
```

5. Na raiz do projeto, execute `npm run build` e depois `node --env-file=.env server/index.mjs`. Abra [o consultório local](http://127.0.0.1:3210/). Se preferir usar `npm start`, defina as variáveis no ambiente antes de iniciar. Mantenha o serviço restrito ao computador local.

## Revisar e guardar uma via

| Documento | Onde encontrar | O que conferir |
| --- | --- | --- |
| Relatório | Relatórios, em uma versão emitida | Criança, destinatário, período, versão e conteúdo autorizado |
| Plano individual | Ficha da criança, na versão do plano | Metas, orientações e revisão |
| Recibo | Financeiro, ao lado do recibo do pagamento | Número, pagador e valor |
| Prontuário | Ficha da criança → Prontuário | Ficha integral, inclusive rascunhos, observações e retornos da família. Uso interno |

1. Aguarde o salvamento e escolha **Assinatura** no documento. Confira nome e CRFa. Para os documentos já emitidos, ambos devem coincidir com a autoria registrada na emissão.
2. Selecione **Baixar prévia** e leia o PDF inteiro. Confira o código de 12 caracteres do rodapé. A prévia fica disponível por até dez minutos na mesma sessão. Ela ainda está sem assinatura. Abrir outra prévia na mesma sessão pode substituir a anterior.
3. Marque a revisão, digite a senha do certificado de teste e escolha **Assinar PDF**. A senha segue apenas para o servidor local naquela operação. O sistema verifica a validade temporal e compara o nome do certificado com a autoria. Desconsidera diferenças de acentos, caixa, espaços e o sufixo de CPF no formato usual do CN. A correspondência de nome não comprova a titularidade do CRFa.
4. Escolha **Baixar via assinada** no histórico. A assinatura fica incorporada ao PDF e pode ser examinada no painel de assinaturas do leitor. A faixa no rodapé identifica a via pelo código e pelo horário de preparo em Brasília. O certificado público incorporado pode revelar o CPF da titular. A assinatura não envia o documento à família ou a outro destinatário.
5. Em **Conferir arquivo**, selecione o PDF baixado. O navegador compara seu SHA-256 com o da via arquivada, sem enviar o arquivo ao servidor. A opção **Dados para conferência** mostra os resumos do PDF e do certificado. O botão de download comum continua disponível para a versão sem assinatura.

## Alterações e recuperação

- Cada emissão de relatório, plano ou recibo possui no máximo uma via assinada. Uma nova versão emitida permite nova assinatura. O prontuário aceita outras vias quando o conteúdo do PDF muda, inclusive em outra data de emissão. O histórico preserva as anteriores.
- Se a família abrir ou responder a uma atividade da criança durante a conferência do prontuário, atualize a prévia e confira novamente. Se outra aba salvou alterações clínicas, recarregue o consultório. Se perder a conexão após confirmar, consulte o histórico antes de repetir a operação.
- A exportação da conta inclui `assinados/<código>.pdf` e `assinados/indice.json`, com o tipo e o identificador do documento, código, instante da assinatura em milissegundos desde a época Unix, certificado, validade, impressão digital e resumos SHA-256 da origem e da via final. Preserve o ZIP em local privado. O backup integral do banco guarda também as outras contas.
- Para desativar novas assinaturas, retire as variáveis do ambiente e reinicie o servidor. O histórico permanece disponível sem certificado e sem senha da chave.

## Alcance da verificação

O servidor cria o PDF a partir dos dados gravados da conta. Cada autorização se refere à prévia conferida naquela sessão. A assinatura usa CMS com SHA-256 e o identificador PDF `ETSI.CAdES.detached`. O servidor verifica os intervalos assinados e a assinatura com o certificado selecionado antes de arquivar. Os arquivos temporários incluem o conteúdo a conferir, os certificados públicos e uma cópia cifrada do PKCS#12. O processamento os remove ao terminar. A confiança no emissor depende de uma validação separada.

O piloto não consulta revogações, não inclui carimbo de tempo de autoridade e não valida a cadeia pública ICP-Brasil. Os testes usaram certificados temporários. Antes de qualquer uso clínico, ainda é preciso avaliar a configuração, as exigências profissionais e a interoperabilidade externa com certificado ICP-Brasil em documento fictício autorizado. O aplicativo não envia PDFs a validadores externos.

Consulte a [Resolução CFFa 777/2025](https://fonoaudiologia.org.br/resolucoes/resolucoes_html/CFFa_N_777_25.htm), as [informações do VALIDAR do ITI](https://validar.iti.gov.br/sobre.html) e os manuais do OpenSSL para [CMS](https://docs.openssl.org/3.5/man1/openssl-cms/) e [PKCS#12](https://docs.openssl.org/3.5/man1/openssl-pkcs12/).
