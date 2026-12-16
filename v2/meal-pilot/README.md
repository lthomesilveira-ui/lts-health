# Registro de refeições no LTS Health

`openMealPilot({onConfirm})` abre o formulário e entrega uma refeição ao
chamador apenas quando a pessoa toca em **Confirmar refeição**. A câmera,
a galeria e o preenchimento manual usam o mesmo formulário. A análise lê
uma miniatura local do centro da imagem e sugere referências por cor e
textura. A imagem é descartada ao fechar ou trocar a foto. O formulário
não transmite a imagem, o nome do arquivo, os pixels ou os metadados.

O catálogo inicial cobre cinco referências da tabela TACO da Unicamp.
Alimentos de aspecto semelhante podem ser confundidos. A porção inicial
de 100 g é a base da tabela. A foto não mede quantidades e não revela
óleo ou molho com segurança. Cada sugestão exige um toque para entrar no
rascunho. É possível ajustar alimento, porção, calorias e nutrientes ou
registrar outros alimentos manualmente.

O botão fica fora da área rolável, dentro da porção visível da tela.
A confirmação bloqueia o formulário até a resposta. Uma nova tentativa
após perda de resposta conserva o identificador e o conteúdo da refeição.
O chamador controla persistência, isolamento e conciliação das fontes.

## Testes sintéticos

A página local de teste não acessa a conta nem o banco de dados.
Com Playwright e os navegadores instalados, execute na raiz do projeto

```sh
node v2/meal-pilot/meal-model.test.mjs
node v2/meal-pilot/meal-vision.test.mjs
node v2/meal-pilot/meal-ui.test.mjs
LTS_MEAL_BROWSER=webkit node v2/meal-pilot/meal-ui.test.mjs
```

O teste de interface usa uma imagem artificial, reabre o formulário em
modo manual e verifica a área de toque após a rolagem. O último cenário
simula uma resposta perdida e recarrega o armazenamento isolado da aba
para conferir a quantidade de refeições e o total.
