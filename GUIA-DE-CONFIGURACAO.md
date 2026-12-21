# SHIFTBOARD: como colocar no ar

São 2 arquivos:

- **Code.gs**: o "servidor". Fica dentro da planilha do Google.
- **index.html**: o site que a equipe abre no celular.

Tempo total: uns 15 minutos.

---

## Antes de tudo: teste o modo demo (opcional)

Dá dois cliques no `index.html` e ele abre no navegador. Sem configurar nada, ele roda em **modo demo**: os dados ficam só no seu navegador. Entra como um funcionário, posta uma oferta, sai ("Switch employee"), entra como outro e testa o fluxo inteiro.

---

## Parte 1: colocar o script na planilha

1. A planilha **SHIFTBOARD Data** já está criada no seu Drive, com todas as abas. Abre ela:
   https://docs.google.com/spreadsheets/d/1DJAIgaceHBubEkhTVquf_s3gq1H2Ym-4RsvPf-RT2RA/edit
2. No menu, clica em **Extensions → Apps Script**.
3. Vai abrir um editor com um arquivo `Code.gs` e um código pequeno. **Apaga tudo** que estiver lá.
4. Abre o `Code.gs` que eu te mandei (no Bloco de Notas ou VS Code), copia **tudo** e cola no editor.
5. Clica no ícone de **disquete (Save)**.
6. Em cima, do lado do botão **Run**, tem um menu de funções. Escolhe **setup** e clica em **Run**.
7. O Google vai pedir autorização:
   - **Review permissions** → escolhe sua conta
   - Vai aparecer "Google hasn't verified this app". Isso é normal, porque o app é seu. Clica em **Advanced** → **Go to SHIFTBOARD (unsafe)** → **Allow**
8. Pronto. O `setup` liga a expiração automática (roda a cada 10 minutos) e confere as abas: `employees`, `offers`, `interests`, `proposals`, `notifications` e `history`.

## Parte 2: publicar o script como Web App

1. No editor do Apps Script, clica em **Deploy → New deployment**.
2. Clica na **engrenagem** do lado de "Select type" e escolhe **Web app**.
3. Preenche assim:
   - Description: `SHIFTBOARD v1`
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Clica em **Deploy** e copia a **Web app URL** (termina em `/exec`).
5. Teste rápido: cola essa URL no navegador. Tem que aparecer algo como `{"ok":true,"data":{"app":"SHIFTBOARD","status":"running"...}}`.

## Parte 3: ligar o site na planilha

1. Abre o `index.html` no Bloco de Notas ou VS Code.
2. Procura (Ctrl+F) por: `var API_URL = "";`
3. Cola a sua URL entre as aspas, assim:
   `var API_URL = "https://script.google.com/macros/s/XXXXXXXX/exec";`
4. Salva o arquivo.

Se abrir o arquivo agora, a faixa amarela de "Demo mode" não aparece mais. A partir daí os dados vão pra planilha.

## Parte 4: colocar o site no ar (GitHub Pages)

1. No GitHub, cria um repositório novo chamado `shiftboard` (**Public**).
2. Clica em **Add file → Upload files**, arrasta o `index.html` e clica em **Commit changes**.
3. Vai em **Settings → Pages**. Em "Branch", escolhe **main** e **/(root)** e clica em **Save**.
4. Em 1 ou 2 minutos o site fica em:
   **https://gbrlfrtssz.github.io/shiftboard/**
5. Esse é o link que você manda pra equipe. Ninguém precisa de conta.

> Alternativa sem GitHub: entra em **app.netlify.com/drop**, arrasta uma pasta com o `index.html` dentro e ele te dá um link na hora.

---

## Coisas importantes

**Se um dia eu te mandar um Code.gs novo:**
Cola por cima, salva e depois vai em **Deploy → Manage deployments → lápis (Edit) → Version: New version → Deploy**. Assim a URL continua a mesma. Se você criar um deployment novo, a URL muda e você vai ter que trocar no `index.html` de novo.

**Se mudar o index.html:**
É só subir o arquivo de novo no GitHub (Add file → Upload files) por cima do antigo.

**A planilha:**
- Não renomeia as abas e não muda a ordem das colunas, senão o app quebra.
- Dá pra olhar tudo à vontade. Se editar uma célula na mão, toma cuidado.
- Pra zerar tudo depois dos testes: apaga as linhas de dados (deixa a linha 1, com os cabeçalhos).
- A planilha continua privada, só sua. A equipe acessa os dados só pelo site.

**Como o app se comporta:**
- O app confere novidades a cada **30 segundos** e também quando a pessoa volta pro app.
- Cada ação (postar, demonstrar interesse, selecionar) leva **1 a 3 segundos**.
- A expiração roda sozinha **a cada 10 minutos**, mesmo com ninguém usando o app. Uma oferta vencida também some na hora da tela, e o servidor bloqueia interesse depois do horário.
- Sem senha: qualquer um que souber o nome e o ID de alguém consegue entrar como essa pessoa (como combinamos pra v1). Nome e ID aparecem pra quem usa o app.
