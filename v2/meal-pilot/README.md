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

O catálogo inicial cobre cinco referências da tabela TACO da Unicamp.
Alimentos de aspecto semelhante podem ser confundidos. A porção inicial
de 100 g é a base da tabela. A foto não mede quantidades e não revela
óleo ou molho com segurança. Cada sugestão local exige um toque para entrar no
rascunho. É possível ajustar alimento, porção, calorias e nutrientes ou
registrar outros alimentos manualmente.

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
