# Medição do Cliente

Boletim de Medição (BM) do contrato com o cliente: lançamento por item ou pelo avanço do P6, faturamento direto, glosas, resumo gerencial, medição por CAPEX e exportação para Excel.

- Acesso pelo login do Portal KZ (código do controle: `medicao-cliente`).
- Padrão CTC App Standard v1.11.1. Só o `app.js` é próprio deste controle; `compartilhado/` vem do modelo.
- `Medicao-do-Cliente-arquivo-unico.html`: versão em arquivo único.
- Depois de editar o `app.js`: `python ferramentas/gerar-arquivo-unico.py`.

Este código não traz dados de contrato. Não coloque bases `.json` nem planilhas da obra neste repositório.
