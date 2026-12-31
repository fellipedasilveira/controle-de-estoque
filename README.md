# Controle de Estoque

Sistema de estoque para loja de perfumes, cosméticos e suplementos. Funciona no navegador do celular e do computador, com os mesmos dados nos dois.

- **Vendas, entradas, perdas e contagem**, com vários produtos de uma vez. Não deixa vender o que não há em estoque.
- **Código de barras** pela câmera do celular ou por leitor USB no computador.
- **Avisos de reposição** pelo estoque mínimo de cada produto.
- **Ganho da loja** (10% do que é vendido) e valor do estoque, visíveis só para a dona. O percentual fica na função `private.commission_rate()`.
- **Conferência de vendas**: cada pedido com cliente ou nota, valor, pago ou a receber, e marca de conferido.
- **Histórico** de quem fez o quê. Cancelar não apaga: gera um estorno.
- **Importação** de planilha (.xlsx ou .csv) e exportação em CSV.

## Colocar no ar

1. **Banco:** crie um projeto no [Supabase](https://supabase.com) (região São Paulo). No *SQL Editor*, cole e execute o arquivo de `supabase/migrations`.
2. **Login:** em *Authentication > Sign In / Providers > Email*, desligue **Confirm email**. O envio de e-mail padrão do Supabase é só para testes, e toda conta nova já precisa ser liberada pela dona.
3. **Site:** publique este repositório em uma hospedagem de sites estáticos (comando `npm run build`, pasta `dist`) com as variáveis de `.env.example`.
4. **Primeiro acesso:** abra o site e crie a conta da dona **antes de divulgar o endereço**: a primeira conta criada vira a dona. As outras ficam bloqueadas até ela liberar na tela *Equipe*.
5. No celular, use *Adicionar à tela inicial* para abrir como aplicativo.

**Backup:** o plano grátis do Supabase não guarda cópias e pausa projetos sem uso por cerca de uma semana. Use *Produtos > Exportar* de tempos em tempos.

**Esqueceu a senha:** troque pelo painel do Supabase, em *Authentication > Users*.

## Desenvolvimento

```sh
npm install
cp .env.example .env.local   # preencha com os dados do Supabase
npm run dev
npm test                     # regras do banco (Postgres embutido) e planilhas
```

O aplicativo só lê as tabelas. Toda gravação passa pelas funções SQL da migração, que conferem a permissão e atualizam saldo e histórico na mesma transação. Para mudar o banco, crie uma nova migração.
