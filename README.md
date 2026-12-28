# Bardo

Aplicativo web estático para criar, editar e ler cifras. Abra `index.html` com duplo clique, sem instalação nem servidor. O arquivo JSON só é importado quando você o seleciona; ele serve para backup e transferência e não é atualizado pelo aplicativo. A versão pública começa com a Biblioteca vazia.

## Online

Acesse [Bardo no GitHub Pages](https://estudiopequenocavaleiro.github.io/bardo/). Para testar com músicas, abra **Dados → Importar backup JSON** e selecione o arquivo no seu dispositivo. Os dados importados ficam naquele navegador e podem ser exportados novamente em **Dados**.

## Abrir

Abra [index.html](./index.html) diretamente. Nesse modo, os dados ficam no armazenamento local do navegador. Se quiser testar em HTTP, use o servidor opcional com Node.js:

```sh
npm run dev
```

Ou, se Python estiver instalado:

```sh
python -m http.server 8000
```

O armazenamento de `file://` e o de `localhost` são separados. Para transferir músicas entre eles, exporte e importe um backup JSON manualmente.
O nome exibido agora é Bardo; as chaves antigas do armazenamento permanecem para preservar as músicas já salvas.

## Implementado

- Biblioteca com busca por título, artista, tags e trechos da letra, inclusive sem acentos, com prévia do trecho encontrado. Três visualizações ficam disponíveis: cards grandes, lista compacta e grade de dois cards por linha no celular. A escolha fica salva neste navegador. Cada música tem ações de **Ler cifra** e **Editar**; tocar no conteúdo também abre a leitura, e segurar abre a escolha de playlist. O editor mantém criação, duplicação e exclusão.
- Persistência local com indicação de salvamento e erro: `localStorage` ao abrir o HTML diretamente e IndexedDB em HTTP.
- Importação de cifra em texto com seções e linhas de acordes, incluindo prévia e avisos de ambiguidade.
- Criação pela letra colada e edição direta dos versos na folha de cifra. Acordes aparecem acima da letra, com âncoras por sílaba, inserção no cursor (Ctrl+K), arrastar e soltar e movimento por seleção de destino.
- O botão **+ Espaço** acrescenta espaço livre ao fim de um verso para acordes de passagem ou sustentação; espaços digitados dentro do verso também oferecem pontos de acorde. Ao importar texto cifrado, `[Refrão] 2X` marca a repetição da seção inteira. No editor, cada trecho repetido pode ter seu próprio início, fim e número de repetições, como versos 1–2 e 3–4.
- Transposição temporária de tom e acordes, mantendo os símbolos salvos.
- Leitura com páginas por seção e divisão por altura da tela, ajuste de fonte, teclado e acesso direto ao editor. A quebra móvel mantém palavras inteiras, reserva espaço para a navegação inferior e ignora páginas de continuação formadas só por linhas vazias.
- A página de Intro destaca o nome da música e separa os acordes instrumentais em blocos legíveis, com quebra de linha no celular.
- No modo leitura, três botões grandes ficam na base: esquerda e direita executam a ação, e **MODO** alterna entre páginas, músicas da biblioteca na ordem visível, tom e fonte. Ao ler uma playlist, o nome dela aparece junto ao da música; avançar da última página passa para a música seguinte e voltar da primeira página abre a anterior. Toque no título para abrir os controles detalhados. Setas esquerda/direita ou Page Up/Page Down seguem o modo ativo; `M` ou espaço alterna o modo.
- Ao lado do ícone de edição, o botão de rolagem alterna entre páginas e leitura contínua de todas as seções. No modo contínuo, os botões inferiores sobem ou descem pela tela e, nas extremidades de uma playlist, passam para a música anterior ou seguinte. A preferência fica salva neste navegador e entra no backup JSON.
- Backup integral em JSON e importação validada com opção de manter ou substituir músicas duplicadas.
- Em **Dados → Compartilhar**, role pela lista completa da Biblioteca em uma área compacta ou busque pelo título, artista ou trecho da letra; toque em **Compartilhar** para enviar um JSON só daquela música pelo menu do celular, quando disponível, ou baixar o arquivo. Em **Importar música JSON**, a música recebida entra com novo ID; se o título já existir, recebe o sufixo “(recebida)”. As playlists e demais músicas não são alteradas.
- Playlists com músicas da Biblioteca: criar, renomear, duplicar, excluir, pesquisar por trechos da letra e conferir uma prévia antes de adicionar. A busca mostra todas as músicas em uma lista rolável de cerca de três itens. Os detalhes das músicas começam fechados ao entrar em Playlists; tocar numa playlist abre e tocar novamente fecha, limpando a busca. Tocar novamente num resultado da busca fecha sua prévia. **Ler playlist** inicia pela primeira música. Segure e arraste playlists ou músicas da lista para reorganizar; no celular, use a alça ⠿ para manter a rolagem livre. As setas também mudam a ordem das músicas. A lista de playlists e a busca são recolhíveis e começam fechadas no celular. As alterações são salvas automaticamente.
- Nomes de playlists não se repetem: o app numera novas listas e cópias quando necessário e avisa ao tentar renomear para um nome já usado. A leitura é a ação principal; duplicar e excluir ficam agrupados abaixo no celular.
- Cada música da playlist pode ter um **Tom ao tocar** próprio ou usar **Original**. Mudanças de tom feitas durante a leitura da playlist são salvas nessa entrada e restauradas na próxima vez, inclusive após fechar o app. O tom original permanece indicado na leitura. O backup JSON inclui esses tons.
- Em **Tons por cantor**, cada música pode guardar vários cantores e seus tons. Escolher **Cantor da playlist** aplica essa voz e seus tons a todas as músicas da lista; cada música também pode ter um cantor ou tom próprio. A caixa mostra **Misto** quando os cantores são diferentes e volta ao nome comum quando todos coincidem. Um cantor sem tom cadastrado aparece em vermelho. O backup JSON inclui esses cadastros e escolhas.
- O tamanho da fonte escolhido durante a leitura é salvo por playlist. Ele vale para todas as músicas da lista, volta ao reabri-la e acompanha o backup JSON.
- A pesquisa da Biblioteca e das Playlists é limpa ao trocar de área.
- Temas claro e escuro.
- Navegação compacta no celular com barra inferior na ordem Biblioteca, Playlists, Leitura e Dados. Durante a leitura, o botão ao lado de Bardo volta para a playlist quando ela estiver ativa; nas outras leituras, volta para a Biblioteca. A Leitura orienta a escolher uma música quando nenhuma está aberta.

- Em **Leitura**, toque no título e depois no microfone para descobrir o tom. A mesma escuta acompanha voz e instrumento automaticamente. O visor mostra nota, frequência, afinação, tempo e notas acumuladas. A análise inicial dura até 20 segundos e pode ser interrompida antes. Aplicar um tom ou fechar a janela desliga o microfone e mantém a análise na memória. Reabra a janela para testar outra sugestão ou **Ouvir mais 10 s**. O histórico é apagado ao tocar em **Recomeçar**, trocar de música ou sair da leitura. O áudio é processado no navegador, sem gravação nem envio.
- O detector ajusta o filtro de ruído e combina notas, acordes, baixo, resoluções e pausas para sugerir até três tons. Os percentuais indicam compatibilidade. A confiança considera correlação com o perfil tonal, diferença entre candidatos, variedade de notas, presença dos graus importantes, estabilidade das estimativas e quantidade de amostras. Toque numa sugestão para aplicá-la à leitura. Em playlists, a preferência é salva como nos ajustes manuais. Sem tom original, a escolha fica no rascunho até salvar no editor.

## Próximos passos

O editor ainda precisa de correção manual da divisão silábica. O reconhecimento de linhas de acordes é heurístico; confira a prévia. A divisão de versos muito longos, anotações, gravação de áudio e PWA ainda não estão implementados. Não há sincronização entre dispositivos.

Antes de importar um backup substituindo todos os dados, exporte os dados locais atuais. Dados do navegador podem ser apagados pelo usuário ou pelo sistema.

Para colocar músicas no site online, use **Dados → Importar backup JSON** e selecione um backup salvo no seu dispositivo. O conteúdo importado fica no armazenamento local daquele navegador.
