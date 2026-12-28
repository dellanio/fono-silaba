# Cadastro clínico e relatórios por destinatário • 0.6

O planejamento 0.5 priorizou os fluxos F2 e F7. Os casos a seguir usam dados fictícios. Os modelos são propostas para validação em consultório.

1. Registrar e editar uma ficha com dois responsáveis. O principal é único e pode ser diferente de quem consentiu. Manter a hipótese, a anamnese e as observações em campos distintos. Preservar o histórico da 0.5.
2. Testar pausa, alta, arquivamento e reativação sem apagar registros. Antes de interromper o acompanhamento, exigir solução de atendimentos pendentes. Enquanto a ficha estiver inativa, manter consulta e relatórios, bloquear novos atendimentos e desativar os links de atividades.
3. Criar modelos de família, escola e médico com conclusão e orientações independentes. Incluir dados adicionais e trechos de evolução somente por seleção. Oferecer conferência antes de emitir um PDF.
4. Recalcular no servidor a origem de cada trecho, o período, os dados permitidos e a sequência de versões. Verificar que alterações de ficha e de sessão não mudam o documento emitido. Renderizar o formato anterior para o acervo da versão 0.5.
5. Inspecionar a prévia em desktop e celular. Verificar os três arquivos de exemplo, a versão portátil, o servidor, o ZIP e a instalação limpa.

## Verificação com o caso fictício

Na ficha de Lia, a troca de responsável principal preservou a identificação de quem consentiu. O modelo familiar passou a oferecer o novo nome com a opção desmarcada. O modelo escolar aceitou o nome da escola e a atividade escolhida sem incluir o texto escrito para a família. Ao revisar a emissão, o sistema solicitou nova seleção dos trechos. O modelo médico incluiu a hipótese mediante escolha explícita.

O teste de integração grava os três documentos com logotipo. Em seguida, altera identificação, hipótese e escola e compara os bytes dos PDFs originais com os exportados. Também verifica a recusa de uma imagem ilegível antes de confirmar a emissão. Os modelos e as regras de compartilhamento ainda precisam de validação profissional antes do uso com dados reais.
