# Registro de refeições no LTS Health

A câmera, a galeria e o preenchimento manual usam o mesmo formulário.
Só a confirmação final entrega os itens revisados ao diário. A pessoa
pode ajustar gramas, unidades e nutrientes, trocar alimentos e remover
ou incluir itens. O diário aceita refeições antigas sem fibra. Nesse caso,
o total de fibra permanece desconhecido. A porção habitual vem da mediana
de até nove registros confirmados do mesmo alimento no histórico carregado.

## Foto rápida

Em Hoje ou Nutrição, toque em **Foto rápida**. A prévia da câmera fica
no aparelho. O disparo ou a escolha de uma foto na galeria autoriza o envio
de uma única foto reduzida à Groq pelo Supabase, conforme indicado junto
ao disparador. A consulta de disponibilidade precede o envio. Se a câmera
estiver bloqueada, use a galeria ou toque em **Buscar**.

Confira o horário da refeição sugerida, os nomes, a confiança e as porções.
Toque na refeição ou no alimento para ajustar. Se o tipo de carne estiver
indefinido, indique qual é ou troque o item. **Confirmar e salvar** aceita
as sugestões exibidas juntas. Fechar sem confirmar descarta o rascunho.

Com câmera já autorizada, alimentos identificados e sem edições, o fluxo
leva três toques (atalho, disparo e confirmação). O navegador pode pedir
permissão ou abrir a câmera do sistema quando não oferece vídeo ao vivo.

## Foto no editor manual

Escolher uma foto permite a leitura local por cor e textura. A imagem
é descartada ao fechar o formulário ou remover a foto. A consulta de
disponibilidade envia apenas a ação e o nome do provedor ao Supabase.

Para pratos mistos, o aparelho usa cor e textura em toda a imagem para
filtrar opções da tabela TACO. As opções podem incluir alimentos parecidos,
por exemplo feijão ou carne. Nenhum alimento é adicionado por essa leitura.
Cada seleção usa 100 g como ponto de partida. Toque em **Revisar porções**
para corrigir as quantidades antes de confirmar. Confira se o preparo e o
corte correspondem à opção e ajuste óleo e molho. Fotos de dois pratos
não duplicam as opções. Use uma foto por prato para a análise externa.

Se a foto não abrir ou a IA não estiver disponível, o aviso explica o motivo.
**Buscar alimentos** permite continuar na mesma refeição sem apagar o rascunho.
**Verificar chave** consulta apenas a presença e o formato do segredo. O
primeiro envio autorizado verifica se a chave é aceita pelo provedor.

## Foto no Groq Free

1. Entre em **Nutrição → Mais opções → Configurar IA gratuita**.
   Toque em **Copiar nome**. Esse nome é exclusivo da conta e não é a chave.
2. Em uma organização [Groq Free](https://console.groq.com/keys) sem pagamento,
   crie uma chave. Ative [Zero Data Retention](https://console.groq.com/settings/data-controls).
3. No painel de segredos das Edge Functions do Supabase, use o nome copiado
   e salve a chave somente como valor. Volte ao aplicativo e toque em
   **Verificar chave**. Excluir o segredo desativa a integração.
4. No editor manual, **Analisar com Groq Free** autoriza o envio de uma
   única imagem JPEG reduzida a 1.024 px pelo Supabase à Groq. A foto é
   separada da conta e do diário e os metadados são removidos. Evite dados
   pessoais no enquadramento. O modelo Qwen 3.8 27B é de prévia. Os itens,
   porções e nutrientes são estimativas, sempre editáveis.

A função `health-meal-vision` autentica a sessão, usa apenas o segredo
`LTS_MEAL_GROQ_FREE_` seguido do UUID do titular em minúsculas sem hífens
e exige consentimento específico para `groq-free`. A chave não passa pelo
app. Não há reenvios automáticos, rotas pagas alternativas ou chave global.
A gratuidade depende de manter a organização no plano Free. O app não pode
verificar o plano da chave. Não configure uma chave de organização pagante.

Na cota publicada de 100 requisições ou 200 mil tokens por dia e 10
requisições ou 8 mil tokens por minuto, vale o primeiro limite atingido pela
organização. A cota real de fotos varia. Ao receber limite ou erro, continue
pela busca manual. Consulte os [limites](https://console.groq.com/docs/rate-limits),
a [documentação de visão](https://console.groq.com/docs/vision) e a
[retenção de dados](https://console.groq.com/docs/your-data).

A função registra apenas eventos técnicos fixos sob `meal.vision.`, sem
imagens, conteúdo de pedidos, respostas, nomes de arquivos ou identificadores.
O teste autenticado de publicação consulta somente a configuração, sem expor
o estado da conta no GitHub ou chamar o modelo.

## Escolher e mover entre refeições

**Editar → refeição de destino → Salvar** muda a classificação do alimento
selecionado. O botão Desfazer faz a mudança inversa enquanto a confirmação
estiver visível. O cabeçalho do novo registro também mantém as quatro
opções à vista, inclusive na revisão depois de uma foto. O sinal de mais
em cada seção escolhe o destino daquela seção.

Uma troca de refeição usa uma atualização restrita ao dono, à data, ao ID
e à classificação anterior do registro ativo. Um registro de um só alimento
usa `meal_slot`. Para vários alimentos, `item_slots` identifica as exceções
pelo índice do alimento original. Os totais diários usam o registro íntegro.
Os subtotais agrupam por destino. Uma proteína conhecida só para o conjunto
continua no total diário, sem atribuição arbitrária a um item.

Use a migração `20270102191441_meal_item_slots.sql` antes da publicação.
Edições de conteúdo ou data seguem o histórico de revisões do diário.
O campo `photo_used` indica o uso de uma imagem. O diário não armazena
a fotografia original.

Para as verificações com diário sintético, configure `LTS_MEAL_BUILD`,
`LTS_MEAL_BROWSER` e `LTS_TEST_CAPTURE` conforme a seção Código de barras.
A opção `--published` confere os arquivos estáticos do site publicado.

    node v2/meal-pilot/meal-move-browser.mjs --published
    node v2/meal-pilot/meal-slot-browser.mjs --published

## Confirmação

O botão fica fora da área rolável, dentro da porção visível da tela.
A confirmação bloqueia o formulário até a resposta. Uma nova tentativa
após perda de resposta conserva o identificador e o conteúdo da refeição.
O chamador controla persistência, isolamento e conciliação das fontes.

## Testes sintéticos

A página local de teste não acessa a conta nem o banco de dados.
Com Playwright e os navegadores instalados, execute na raiz do projeto

```sh
node --test supabase/functions/health-meal-vision/handler.test.mjs
node v2/meal-pilot/meal-portions.test.mjs
node v2/meal-pilot/meal-photo-browser.mjs
node v2/quick-water-volume-browser.mjs
node v2/meal-pilot/meal-model.test.mjs
node v2/meal-pilot/meal-vision.test.mjs
node v2/meal-pilot/meal-ui.test.mjs
LTS_MEAL_BROWSER=webkit node v2/meal-pilot/meal-ui.test.mjs
```

O teste de interface usa uma imagem artificial, reabre o formulário em
modo manual e verifica a área de toque após a rolagem. O último cenário
simula uma resposta perdida e recarrega o armazenamento isolado da aba
para conferir a quantidade de refeições e o total.

## Busca e atalhos

A cada letra a consulta roda localmente sobre o histórico autorizado e a
tabela TACO. A base pessoal contém apenas sugestões. Totais diários ou por
refeição sem nomes de alimentos não viram itens por inferência. As unidades
sem equivalência documentada em gramas continuam na medida original.
O atalho de uma refeição e a escolha de um alimento só preenchem o rascunho.
A confirmação usa um identificador estável. Desfazer registra uma reversão
do mesmo usuário e dia. Nenhuma linha anterior é apagada.

O LTS tem precedência na mesma data e refeição. Outros horários do MFP
só entram quando os horários podem ser separados e os subtotais conferem
com a energia e a proteína do dia. Se só existir um total diário ou houver
conflito, a pessoa pode escolher o diário do dia e os dois não são somados.
Uma escolha explícita prevalece.

## Código de barras

O botão aparece em sete contextos. Em `week-view.js`, `snapMealButton`
atende Hoje e Diário de uma data anterior. Em `nutrition-product.js`,
`quickMarkup()` atende Nutrição. Em `meal-ui.js`, `quickMarkup(true)`
atende Buscar alimento, Registrar refeição, Mais opções e a revisão
após foto. Todas as entradas usam `mountBarcode`.

Toque em **Código de barras** e centralize
o código na câmera. Com permissão concedida, duas leituras iguais válidas
acionam a consulta. Confirme o nome, o horário, a porção e os nutrientes do
rótulo. Toque em **Confirmar refeição** para salvar. Só essa ação grava
no diário. É possível escolher uma foto ou digitar o número.

O leitor prioriza uma ficha pessoal vinculada ao código ou uma porção
conferida no catálogo local. Um nome parecido nunca identifica o produto
automaticamente. O volume consumido no passado não define a embalagem.
A câmera e a foto do código são processadas no aparelho. Se necessário, só os dígitos
validados seguem para o [Open Food Facts](https://world.openfoodfacts.org/data)
(ODbL). Os valores do catálogo podem divergir de outras versões do rótulo.
A porção usa g ou mL, sem converter volume em massa. Se o rótulo não
informar o tamanho da porção, ajuste a referência de 100 g ou 100 mL.
**Buscar por nome** abre a busca local mesmo sem câmera, sem conexão com
o catálogo, sem produto ou com tabela incompleta. O termo que a pessoa já digitou tem
prioridade. Em caso de tabela incompleta, confira o alimento sugerido ou
use **Criar pelo rótulo**. O cadastro fica vinculado ao código em Meus
alimentos neste navegador, separado do diário.

Para verificar o site publicado, use o diretório da compilação correspondente
em `LTS_MEAL_BUILD`, defina `LTS_MEAL_BROWSER` como chromium ou webkit e
use `LTS_TEST_CAPTURE` para salvar as capturas. A conta, o diário e as
respostas externas são simulados. Os testes conferem os arquivos públicos.

    node v2/meal-pilot/barcode-matrix-browser.mjs --published
    node v2/meal-pilot/barcode-cycle-browser.mjs --published

O teste de navegador usa um vídeo de barras EAN e um diário em memória.
Para usar a consulta pública real em vez de respostas locais, acrescente
`--live` a `meal-barcode-browser.mjs`. Para verificar o pacote do Pages,
defina `LTS_BARCODE_BUILD` com o caminho absoluto da pasta compilada.

    node v2/meal-pilot/meal-barcode.test.mjs
    node v2/meal-pilot/meal-barcode-browser.mjs
    node v2/meal-pilot/meal-barcode-live.test.mjs --live

Teste isolado de 390 px com Playwright a partir da raiz do repositório

    node v2/meal-pilot/meal-fast-browser.mjs
    node --test v2/meal-pilot/*.test.mjs v2/meal-overlap.test.mjs
