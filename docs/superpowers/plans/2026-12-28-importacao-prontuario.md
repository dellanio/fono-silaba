# Fichas, histórico anterior e prontuário individual • 1.0

Esta entrega da fase 3 permite trazer fichas e anotações de uma planilha e guardar uma cópia clínica individual em PDF. O consultório segue como piloto local para casos fictícios. Integração com calendários externos, colaboração em equipe e assinatura eletrônica ficam fora desta entrega.

## Escolher o destino

- Em **Crianças → Importar fichas**, cadastre uma ou várias crianças novas. Uma ficha já existente com o mesmo nome e nascimento bloqueia o lote, mesmo arquivada. Cada ficha nova começa ativa, com um responsável principal e consentimento pendente. Complete os demais contatos e registre o consentimento de teste diretamente na ficha.
- Em **Crianças → Ficha → Prontuário → Importar histórico**, acrescente anotações à criança selecionada. O nome e o nascimento de cada linha precisam coincidir com os da ficha. A comparação de nomes ignora diferenças de maiúsculas, acentos e espaçamento. Confira a identidade da criança, especialmente em caso de homônimos. Uma ficha arquivada precisa ser restaurada primeiro.
- Use **Selecionar arquivo**, arraste o arquivo ou escolha **Colar dados** e inclua os cabeçalhos. A leitura ocorre no navegador. A prévia permite revisar as fichas e anotações antes da confirmação. Apenas os dados confirmados seguem para o armazenamento do consultório. O arquivo de origem fica fora do cadastro.
- Um problema de leitura ou validação impede a gravação do lote inteiro. Corrija o arquivo ou o texto e faça nova conferência. No servidor, aguarde o salvamento antes de fechar a aba. Se outra aba alterou o cadastro, confira o aviso de conflito antes de repetir a importação.

## Preencher as colunas

O modelo de fichas inclui dois exemplos fictícios. Substitua as linhas de exemplo antes de testar outros cadastros. O modelo para acrescentar histórico traz apenas o cabeçalho.

| Grupo | Colunas | Preenchimento |
| --- | --- | --- |
| Identificação | `nome_crianca`, `nascimento` | Obrigatórias nos dois modelos. |
| Responsável principal | `responsavel`, `parentesco` | Obrigatórias para novas fichas. |
| Contato | `whatsapp`, `email` | Opcionais. Use número brasileiro com DDD. |
| Ficha clínica | `escola`, `queixa`, `diagnostico`, `observacoes` | Opcionais. Observações são internas. |
| Anamnese | `gestacao_parto`, `desenvolvimento_motor`, `fala_linguagem`, `audicao`, `alimentacao`, `sono`, `vida_escolar`, `historico_familiar`, `expectativa_familia` | Opcionais. Até 1.800 caracteres por seção. |
| Meta | `meta`, `area`, `criterio` | Preencha meta e área juntas. Critério opcional. |
| Histórico | `data_historico`, `autor_historico`, `historico` | Informe data e texto juntos. Até 4.000 caracteres por texto. Autoria opcional. |

Para criar várias metas ou trazer várias anotações da mesma criança, use uma linha por meta ou anotação e repita os dados de cadastro e o responsável sem alterações. A mesma meta e área com critérios diferentes impedem a confirmação. Uma anotação repetida para a mesma criança, data e texto também bloqueia o lote.

Para o **histórico de uma ficha existente**, use apenas os grupos de identificação e histórico. Só a autoria pode ficar em branco. Exemplo de CSV para a ficha fictícia criada pelo modelo de novas fichas.

```csv
nome_crianca;nascimento;data_historico;autor_historico;historico
Bruna Lima;16/02/2021;10/11/2025;Clara Neves;Bruna escolheu figuras para ilustrar a história.
```

Use datas em `dd/mm/aaaa` ou `aaaa-mm-dd`. A data da anotação deve ficar entre o nascimento e hoje. Em CSV, use UTF-8 e separe os campos com ponto e vírgula, vírgula ou tabulação. Use aspas duplas para campos que contenham o separador ou quebras de linha. Em XLSX, mantenha uma única aba visível, com valores sem fórmulas. Datas de planilha com formato de data também são aceitas.

O limite por arquivo é 1 MiB, 1.000 linhas de dados além do cabeçalho e 64 colunas. O leitor de XLSX limita o conteúdo descompactado a 8 MiB e 128 entradas. O consultório local aceita até 4 MiB por gravação, incluindo os dados anteriores e anexos. A importação reserva 64 KiB desse total.

## Conferir o prontuário

A linha do tempo apresenta os itens mais recentes primeiro. A busca ignora acentos. Filtre por sessões, histórico importado, planos, relatórios ou agenda. Expanda uma anotação para consultar o texto e a data de importação. As anotações confirmadas ficam preservadas. Não há edição ou exclusão do histórico importado. O sistema não cria sessões, presenças, tentativas, cobranças ou compartilhamentos a partir desses textos.

**Prontuário em PDF** reúne os dados da criança selecionada, inclusive contatos, anamnese, metas, anotações, agenda, sessões, versões anteriores, planos, relatórios emitidos e atividades com os retornos disponíveis. Rascunhos são identificados. A busca e os filtros não reduzem a cópia. O arquivo é de uso interno. Guarde-o em local privado. Imagens e áudios das atividades aparecem por descrição. Dados financeiros e chaves dos links não fazem parte do PDF.

No servidor, a geração requer uma sessão autenticada e a revisão atual do consultório. O portal não oferece acesso ao prontuário. O ZIP de exportação da conta preserva as anotações em `consultorio.json`. O PDF individual é gerado separadamente. O recurso de importação lê planilhas e não restaura esse ZIP.

## Verificar a entrega

1. Execute `npm ci`, `npm run build`, `npm run exemplos` e `npm test`. Em `dist/exemplos/`, confira `Prontuario_Exemplo_1.0.pdf` e os pares XLSX e CSV de `Modelo_Fichas_1.0` e `Modelo_Historico_1.0`.
2. Abra `dist/Fono_Infantil_1.0.html` e use **Testar com exemplo** na importação de fichas. Confira duas fichas, duas anotações para Bruna e uma para Davi. Cancele a conferência e confirme que nada mudou. Repita e confirme a gravação.
3. Tente importar o mesmo modelo de fichas de novo. Abra o prontuário de Bruna e teste o CSV acima com um nome diferente. Ambos os casos devem apontar a linha inválida e manter o estado anterior.
4. Importe o CSV correto para Bruna. Abra a anotação, filtre a linha do tempo por sessões e gere o PDF. A anotação deve aparecer no PDF mesmo com o filtro ativo. Confira a ausência de dados de Davi e de cobranças.
5. No servidor, repita com contas de teste distintas, confira os retornos no prontuário da titular e verifique que os acessos da família mostram só o conteúdo destinado a ela.
