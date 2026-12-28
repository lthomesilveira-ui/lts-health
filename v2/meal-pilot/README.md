# Registro de refeições no LTS Health

A câmera, a galeria e o preenchimento manual usam o mesmo formulário.
Só **Confirmar refeição** entrega os itens revisados ao diário. A pessoa
pode ajustar gramas, unidades e nutrientes, trocar alimentos e remover
ou incluir itens. O diário aceita refeições antigas sem fibra. Nesse caso,
o total de fibra permanece desconhecido. A porção habitual vem da mediana
de até nove registros confirmados do mesmo alimento no histórico carregado.

## Foto no aparelho

Escolher uma foto permite a leitura local por cor e textura. A imagem
é descartada ao fechar o formulário ou remover a foto. A consulta de
disponibilidade envia apenas a ação de consulta ao Supabase.

Para pratos mistos, o aparelho usa cor e textura em toda a imagem para
filtrar opções da tabela TACO. As opções podem incluir alimentos parecidos,
por exemplo feijão ou carne. Nenhum alimento é adicionado por essa leitura.
Cada seleção usa 100 g como ponto de partida. Toque em **Revisar porções**
para corrigir as quantidades antes de confirmar. Confira se o preparo e o
corte correspondem à opção e ajuste óleo e molho. Fotos de dois pratos
não duplicam as opções. Use uma foto por prato para a análise externa.

Se a foto não abrir ou a IA não estiver disponível, o aviso explica o motivo.
**Buscar alimentos** permite continuar na mesma refeição sem apagar o rascunho.
Verificar a conexão só consulta a disponibilidade. Apenas um novo toque
em **Analisar com IA** pode solicitar uma análise cobrada.

O servidor registra códigos técnicos fixos sob `meal.vision.` para distinguir
chave ausente, crédito insuficiente, autorização recusada, fila, resposta
inválida, imagem ilegível e tempo esgotado. Não registre conteúdo de pedidos,
respostas, identificadores de pessoas, nomes de arquivos nem imagens.
A verificação autenticada de publicação consulta apenas `status` e verifica
o formato da resposta sem emitir o estado da conta no GitHub.

## Análise opcional pela OpenAI

A função `health-meal-vision` autentica a sessão e procura apenas o
segredo específico da conta. Para habilitar com a aprovação do titular,
abra uma foto e consulte **IA, privacidade e custo**. Copie o nome do segredo
exibido ali para o painel de segredos do Supabase e configure o valor
diretamente no painel. Não guarde a chave no repositório, navegador ou diário.
Remover o segredo desabilita o serviço. O aplicativo não usa uma chave compartilhada.

**Analisar com IA** autoriza o envio de uma imagem JPEG reduzida a 1.024 px
pelo Supabase para a API Responses da OpenAI. O serviço remove metadados,
não envia o histórico, usa `store: false` e não grava no diário. O modelo
`gpt-5.4-mini` sugere até 12 itens. A confiança é qualitativa e as porções
são estimativas. O preço depende dos tokens processados. A API pode reter
dados de segurança por até 30 dias. Não há segunda tentativa automática.
Revise o [preço](https://developers.openai.com/api/docs/pricing/) e a
[política de dados](https://developers.openai.com/api/docs/guides/your-data/).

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

Para embalagens, a foto do código é lida no aparelho. Só a confirmação da
consulta envia o código de barras ao Open Food Facts. Sem cobertura, use a
busca local ou registre os valores da embalagem.

Teste isolado de 390 px com Playwright a partir da raiz do repositório

    node v2/meal-pilot/meal-fast-browser.mjs
    node --test v2/meal-pilot/*.test.mjs v2/meal-overlap.test.mjs
