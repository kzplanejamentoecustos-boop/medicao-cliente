/* =============================================================================
   Medicao do Cliente — app.js
   Versao: 1.0.0
   Feito a partir do CTC App Base 1.8.1 (padrao CTC App Standard v1.11.1), o mesmo
   modelo do Controle de Requisicoes.

   O QUE ESTE CONTROLE FAZ
   Substitui a planilha do Boletim de Medicao (BM) enviado ao cliente:
   - Planilha contratual (EAP) com preco, medicao por BM, acumulado e saldo (aba BMM).
   - Lancamento do mes por % no mes ou % acumulado, ou pela importacao do avanco do P6
     (aba Avanco Cronograma).
   - Faturamento direto (aba FTD) e glosa tecnica (aba GLOSA TECNICA).
   - Resumo gerencial: NF, retencao, desconto do adiantamento, ISS, INSS e liquido (aba RESUMO).
   - Medicao por CAPEX (aba CAPEX, colunas de realizado) e resumo interno.
   - Conferencias automaticas antes de fechar o BM e exportacao para Excel.

   REGRAS DESTE ARQUIVO
   - Interface montada SOMENTE com componentes de ./compartilhado/componentes.js
   - Logica comum SOMENTE de ./compartilhado/funcionalidades.js
   - Login e nuvem do Portal KZ SOMENTE de ./compartilhado/acesso-kz.js
   - Nenhum estilo proprio: toda a aparencia vem de design-system.css
   - Dados de demonstracao sao FICTICIOS. A base real NUNCA vai para o repositorio.

   ESTRUTURA
   00. Configuracao de acesso e base
   01. Dados
   02. Calculos da medicao
   03. Excel (leitura e geracao)
   04. Pagina: Painel e conferencias
   05. Pagina: Boletim (planilha do BM)
   06. Pagina: Lancar medicao e importacao do P6
   07. Paginas: Faturamento direto e Glosa tecnica
   08. Paginas: Resumo gerencial, CAPEX, Boletins e Contrato
   09. Montagem do aplicativo
   10. Abertura: Portal KZ -> tela de entrada -> Privacidade e Termos
   ========================================================================== */

import {
  h, montarAplicativo, criarPainel, criarKpi, criarBadge, criarAlerta, criarBarras,
  criarTabela, criarBarraFiltros, criarFormulario, criarModal, confirmar,
  criarBotao, criarCampo, criarSegmentado, criarAbas, toast,
  criarTelaEntrada, criarBotaoSessao, abrirPainelControlador, abrirEditorCabecalho,
  mostrarBoasVindas, exigirAceitePrivacidade, mostrarCarregamento,
} from './compartilhado/componentes.js';

import {
  formatarData, formatarNumero, formatarMoeda, formatarPercentual, paraNumero, normalizarTexto,
  criarBaseVazia, validarBase, criarSessao, protegerSaida, criarArmazenamentoNavegador, criarArmazenamentoNuvem,
} from './compartilhado/funcionalidades.js';

import {
  iniciarFirebase, observarLogin, sair, obraDaUrl, obrasComAcesso, papelNaObra,
  criarTelaLogin, criarTelaEscolhaObra, criarTelaAviso, criarArmazenamentoObra,
} from './compartilhado/acesso-kz.js';


/* =============================================================================
   00. CONFIGURACAO DE ACESSO E BASE
   ========================================================================== */

/** Identificador do formato da base JSON deste aplicativo. */
const FORMATO_BASE = 'medicao-cliente';

/** Senha do administrador (so usada sem o Portal KZ, em testes): mesmo resumo do modelo. */
const ADMINISTRADOR = {
  sal: 'ctc-admin',
  hash: 'f2f245cf92a833af7871b94deaf025b0b361f7a3757789124153738c26132614',
};

const NOME_PERFIL = { controlador: 'Controlador', visualizador: 'Visualizador', administrador: 'Administrador' };

const sessao = criarSessao();
let baseDemonstrativa = false;

/**
 * ACESSO PELO PORTAL KZ.
 *   controle: codigo do controle cadastrado na obra, no Portal
 *   link:     trecho do endereco publicado (GitHub Pages: /medicao-cliente/)
 *   exigir:   false SO para testes locais sem login
 */
const PORTAL_KZ = {
  exigir: true,
  nome: 'Medição do Cliente',
  controle: 'medicao-cliente',
  link: 'medicao-cliente',
  firebase: {
    apiKey: 'AIzaSyCk1hdv3h8A2gDOcaZDRuRtceDiG2bvXOc',
    authDomain: 'kz-planejamento-e-custos.firebaseapp.com',
    projectId: 'kz-planejamento-e-custos',
    storageBucket: 'kz-planejamento-e-custos.firebasestorage.app',
    messagingSenderId: '755715307647',
    appId: '1:755715307647:web:6573d0437b23b880bae74a',
  },
};

const PRIVACIDADE = {
  finalidade: 'Exclusivamente para elaborar, conferir e emitir o boletim de medição da obra enviado ao cliente.',
  dadosPessoais: [
    'Assinantes do boletim: nome e cargo.',
    'Fornecedores do faturamento direto: razão social e número da nota fiscal.',
  ],
  natureza: 'Os valores são informações de gestão da medição. Eles não substituem o contrato, as notas fiscais e os registros contábeis oficiais.',
};

const ETAPAS_CARREGAMENTO_APP = {
  json: ['Lendo o arquivo da base', 'Conferindo a estrutura dos dados', 'Carregando a planilha contratual', 'Carregando medições e notas', 'Calculando acumulados e saldos', 'Base pronta'],
  nuvem: ['Baixando da nuvem', 'Conferindo a estrutura dos dados', 'Carregando a planilha contratual', 'Carregando medições e notas', 'Calculando acumulados e saldos', 'Base pronta'],
};

let armazenamento = criarArmazenamentoNuvem({
  chave: 'medicao-cliente',
  colecao: 'medicao_cliente_versoes',
  alternativo: criarArmazenamentoNavegador({
    banco: 'medicao-cliente',
    descricao: 'neste navegador (Firebase ainda não configurado)',
  }),
});

const IDENTIDADE_PADRAO = { logo: null, titulo: 'Medição do Cliente', subtitulo: 'Obra (a preencher)' };
let identidade = { ...IDENTIDADE_PADRAO };


/* =============================================================================
   01. DADOS
   dados = {
     contrato:  { contratante, contratada, cnpj, projeto, pedido, dataInicial, primeiraCompetencia: 'aaaa-mm',
                  valorContratual, fdPrevisto, tap, centroCusto, assinantes: {...}, taxas: {...} },
     capex:     [{ codigo, nome, grupo }],
     itens:     [[nivel, item, descricao]                                          -> titulo
                 [nivel, item, descricao, idP6, qtde, unidade, preco, indiceCapex]] -> item medido
     medicoes:  [{ n, status: 'aberto'|'fechado', aditivos, reajuste, descontoInformado, q: { item: quantidade } }],
     notas:     [{ id, capex, descricao, bm, fornecedor, nf, emissao, valor }],
     glosas:    [{ id, bm, descricao, ponderacao, valor, justificativa }],
   }
   Os itens sao listas (e nao objetos) para a base caber no limite da nuvem (cerca de 900 KB).
   ========================================================================== */

const AVISO_FICTICIO = 'Todos os dados exibidos são fictícios, gerados apenas para demonstração.';

const TAXAS_PADRAO = {
  adiantamento: 0.2, descontoAdiantamento: 0.2, retencao: 0.025,
  issBase: 0.6, issAliquota: 0.05, inssBase: 0.35, inssAliquota: 0.11,
};
const ASSINANTES = [
  ['contratada', 'Contratada'], ['coordenador', 'Coordenador de medições'], ['gestor', 'Gestor do contrato'],
  ['gerente', 'Gerente da área'], ['administrador', 'Adm. contratual'],
];
const CONTRATO_PADRAO = {
  contratante: '', contratada: '', cnpj: '', projeto: '', pedido: '', dataInicial: '', primeiraCompetencia: '',
  valorContratual: 0, fdPrevisto: 0, tap: '', centroCusto: '', assinantes: {}, taxas: { ...TAXAS_PADRAO },
};

let contrato = { ...CONTRATO_PADRAO };
let capex = [];
let itensBrutos = [];
let medicoes = [];
let notas = [];
let glosas = [];

/* montados a partir dos itens */
let nos = [];
let indicePorItem = new Map();
let indicePorP6 = new Map();
let bmAtual = 1;

const emLista = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(v) ? v : 0);
let sequenciaIds = 0;
function novoId(prefixo) {
  sequenciaIds += 1;
  return `${prefixo}-${Date.now().toString(36)}-${sequenciaIds}`;
}

function dadosEmBranco() {
  const mes = formatarData(new Date(), 'iso-mes');
  return {
    contrato: { ...CONTRATO_PADRAO, primeiraCompetencia: mes }, capex: [], itens: [],
    medicoes: [{ n: 1, status: 'aberto', q: {} }], notas: [], glosas: [],
  };
}

/** Base de demonstracao: dados FICTICIOS. */
function criarBaseDemonstrativa() {
  const itens = [
    [0, '1', 'OBRA FICTÍCIA DE DEMONSTRAÇÃO'],
    [1, '1.1', 'CANTEIRO E ADMINISTRAÇÃO'],
    [2, '1.1.1', 'Mobilização fictícia', 'DEMO-001', 1, 'VB', 200000, 0],
    [2, '1.1.2', 'Administração da obra - Mês 01', 'DEMO-002', 1, 'VB', 80000, 0],
    [2, '1.1.3', 'Administração da obra - Mês 02', 'DEMO-003', 1, 'VB', 80000, 0],
    [1, '1.2', 'FUNDAÇÃO'],
    [2, '1.2.1', 'Estacas'],
    [3, '1.2.1.1', 'Estacas fictícias - trecho A', 'DEMO-004', 1, 'VB', 450000, 1],
    [3, '1.2.1.2', 'Estacas fictícias - trecho B', 'DEMO-005', 1, 'VB', 390000, 1],
    [2, '1.2.2', 'Blocos'],
    [3, '1.2.2.1', 'Blocos fictícios', 'DEMO-006', 1, 'VB', 300000, 1],
  ];
  return {
    ...criarBaseVazia(FORMATO_BASE),
    dados: {
      contrato: { ...CONTRATO_PADRAO, contratante: 'Cliente Fictício', contratada: 'Construtora Fictícia', projeto: 'Obra fictícia', primeiraCompetencia: '2026-01', valorContratual: 1500000, fdPrevisto: 250000 },
      capex: [{ codigo: 'DEMO-IND', nome: 'Custos indiretos', grupo: 'Indiretos' }, { codigo: 'DEMO-DIR', nome: 'Fundação', grupo: 'Diretos' }],
      itens,
      medicoes: [
        { n: 1, status: 'fechado', q: { '1.1.1': 0.6, '1.1.2': 1, '1.2.1.1': 0.25 } },
        { n: 2, status: 'aberto', q: { '1.1.1': 0.4, '1.1.3': 1, '1.2.1.1': 0.35 } },
      ],
      notas: [{ id: 'nota-demo-1', capex: 'DEMO-DIR', descricao: 'Aço fictício', bm: 2, fornecedor: 'Fornecedor Fictício 1', nf: 'DEMO-1001', emissao: '2026-02-10', valor: 42000 }],
      glosas: [],
    },
  };
}

/** Monta a arvore da planilha contratual a partir das listas gravadas na base. */
function montarNos() {
  const pilha = [];
  nos = itensBrutos.map((l, i) => {
    const nivel = Number(l[0]) || 0;
    pilha.length = nivel;
    const pai = nivel > 0 ? (pilha[nivel - 1] ?? -1) : -1;
    pilha[nivel] = i;
    const folha = l.length > 3;
    return {
      i, nivel, item: String(l[1]), descricao: String(l[2] ?? ''), pai, folha,
      idP6: folha ? String(l[3] ?? '') : '', qtde: folha ? num(l[4]) : 0, unidade: folha ? String(l[5] ?? '') : '',
      preco: folha ? num(l[6]) : 0, capex: folha ? (l[7] ?? -1) : -1,
    };
  });
  indicePorItem = new Map(nos.map((n) => [n.item, n.i]));
  indicePorP6 = new Map(nos.filter((n) => n.idP6).map((n) => [n.idP6, n.i]));
}

function carregarDados(base) {
  const dados = base.dados || {};
  contrato = {
    ...CONTRATO_PADRAO, ...(dados.contrato || {}),
    assinantes: { ...((dados.contrato || {}).assinantes || {}) },
    taxas: { ...TAXAS_PADRAO, ...((dados.contrato || {}).taxas || {}) },
  };
  capex = emLista(dados.capex);
  itensBrutos = emLista(dados.itens);
  medicoes = emLista(dados.medicoes).map((m) => ({ ...m, q: { ...(m.q || {}) } })).sort((a, b) => a.n - b.n);
  if (!medicoes.length) medicoes = [{ n: 1, status: 'aberto', q: {} }];
  notas = emLista(dados.notas);
  glosas = emLista(dados.glosas);
  bmAtual = medicoes[medicoes.length - 1].n;
  montarNos();
  cacheCalculo.clear();
}

function obterBaseParaSalvar() {
  const { base } = sessao.obter();
  return { ...base, identidade, dados: { ...base.dados, contrato, capex, itens: itensBrutos, medicoes, notas, glosas } };
}


/* =============================================================================
   02. CALCULOS DA MEDICAO (mesmas regras da planilha)
   ========================================================================== */

let appAtual = null;
const cacheCalculo = new Map();

function atualizarTela() {
  if (appAtual && appAtual.paginaAtual()) appAtual.navegar(appAtual.paginaAtual());
}
function marcarMudanca() {
  cacheCalculo.clear();
  sessao.marcarAlteracao();
}
function registrarAlteracao() {
  marcarMudanca();
  atualizarTela();
}

const arred6 = (v) => Math.round((v + Number.EPSILON) * 1e6) / 1e6;
const centavos = (v) => Math.round(v * 100) / 100;
const reais = (v) => formatarMoeda(Math.abs(v) < 0.005 ? 0 : v);
const pct = (v, casas = 2) => formatarPercentual(v, { casas, fracao: true });
const rotuloBm = (n) => `BM ${String(n).padStart(2, '0')}`;
const medicaoDe = (n) => medicoes.find((m) => m.n === n) || null;
const bmAberto = (n) => Boolean(medicaoDe(n)) && medicaoDe(n).status !== 'fechado';
const podeLancar = (n) => sessao.podeEditar() && bmAberto(n);
const nomeCapex = (codigo) => (capex.find((c) => c.codigo === codigo) || {}).nome || codigo || '—';

/** Competencia do BM: primeiro e ultimo dia do mes (aaaa-mm-dd). */
function periodoDe(n) {
  const [ano, mes] = String(contrato.primeiraCompetencia || '').split('-').map(Number);
  if (!ano || !mes) return { inicio: null, fim: null, texto: '—' };
  const inicio = new Date(ano, mes - 1 + (n - 1), 1);
  const fim = new Date(ano, mes - 1 + n, 0);
  return { inicio, fim, texto: `${formatarData(inicio)} a ${formatarData(fim)}` };
}
function competencia(n) {
  const { fim } = periodoDe(n);
  return fim ? `${String(fim.getMonth() + 1).padStart(2, '0')}/${fim.getFullYear()}` : '—';
}

/** Quantidades e valores de cada linha ate o BM n: titulos somam os itens abaixo deles. */
function calculo(n) {
  if (cacheCalculo.has(n)) return cacheCalculo.get(n);
  const tam = nos.length;
  const c = {
    qAnt: new Float64Array(tam), qMes: new Float64Array(tam),
    total: new Float64Array(tam), ant: new Float64Array(tam), mes: new Float64Array(tam),
  };
  medicoes.forEach((m) => {
    if (m.n > n) return;
    const alvo = m.n === n ? c.qMes : c.qAnt;
    Object.entries(m.q).forEach(([item, q]) => {
      const i = indicePorItem.get(item);
      if (i !== undefined) alvo[i] += num(q);
    });
  });
  for (let i = tam - 1; i >= 0; i -= 1) {
    const no = nos[i];
    if (no.folha) {
      c.total[i] = no.qtde * no.preco;
      c.ant[i] = c.qAnt[i] * no.preco;
      c.mes[i] = c.qMes[i] * no.preco;
    }
    if (no.pai >= 0) {
      c.total[no.pai] += c.total[i];
      c.ant[no.pai] += c.ant[i];
      c.mes[no.pai] += c.mes[i];
    }
  }
  const raizes = nos.filter((no) => no.pai < 0);
  c.contratado = raizes.reduce((s, no) => s + c.total[no.i], 0);
  c.anterior = raizes.reduce((s, no) => s + c.ant[no.i], 0);
  c.noMes = raizes.reduce((s, no) => s + c.mes[no.i], 0);
  c.acumulado = c.anterior + c.noMes;
  cacheCalculo.set(n, c);
  return c;
}

/** Linha do quadro gerencial de um BM (aba RESUMO). Descontos e retencoes sao negativos. */
function resumoBm(n) {
  const m = medicaoDe(n) || {};
  const t = contrato.taxas;
  const servicos = calculo(n).noMes;
  const aditivos = num(m.aditivos);
  const reajuste = num(m.reajuste);
  const fd = notas.filter((x) => x.bm === n).reduce((s, x) => s + num(x.valor), 0);
  const bruto = servicos + aditivos + reajuste - fd;
  const descontoCalculado = (servicos + aditivos) * t.descontoAdiantamento;
  const r = {
    n, servicos, aditivos, reajuste, fd, bruto, descontoCalculado,
    adiantamento: 0,
    retencao: -bruto * t.retencao,
    desconto: -(Number.isFinite(m.descontoInformado) ? m.descontoInformado : descontoCalculado),
    glosa: -glosas.filter((x) => x.bm === n).reduce((s, x) => s + num(x.valor), 0),
    iss: -bruto * t.issBase * t.issAliquota,
    inss: -bruto * t.inssBase * t.inssAliquota,
  };
  r.liquido = r.bruto + r.retencao + r.desconto + r.glosa + r.iss + r.inss;
  return r;
}

/** Quadro gerencial completo ate o BM n, com a linha 0 (adiantamento) e os acumulados. */
function quadroGerencial(n) {
  const valorTotal = contrato.valorContratual || calculo(n).contratado;
  const adiantamento = valorTotal * contrato.taxas.adiantamento;
  const zero = { n: 0, servicos: 0, aditivos: 0, reajuste: 0, fd: 0, bruto: 0, retencao: 0, desconto: 0, glosa: 0, iss: 0, inss: 0, adiantamento, liquido: adiantamento };
  const linhas = [zero, ...medicoes.filter((m) => m.n <= n).map((m) => resumoBm(m.n))];
  const acumulado = {};
  ['adiantamento', 'servicos', 'aditivos', 'reajuste', 'fd', 'bruto', 'retencao', 'desconto', 'glosa', 'iss', 'inss', 'liquido']
    .forEach((k) => { acumulado[k] = linhas.reduce((s, l) => s + l[k], 0); });
  const atual = linhas[linhas.length - 1];
  const contratual = valorTotal + acumulado.aditivos;
  return {
    linhas, acumulado, atual, valorTotal, contratual, adiantamento,
    faturadoAnterior: acumulado.bruto - atual.bruto,
    pagoAnterior: acumulado.liquido - atual.liquido,
    saldoContratual: contratual - (acumulado.servicos + acumulado.aditivos),
    saldoAdiantamento: adiantamento + acumulado.desconto,
    faturamentoEmpresa: contratual - contrato.fdPrevisto,
    retencaoPrevista: contratual * contrato.taxas.retencao,
  };
}

/** Grava a quantidade medida de um item no BM (zero remove o lancamento). */
function gravarQuantidade(n, item, q) {
  const m = medicaoDe(n);
  const valor = Math.round(q * 1e10) / 1e10;
  if (valor === 0) delete m.q[item];
  else m.q[item] = valor;
}

/** Conferencias do BM: { tipo: success|warning|danger, titulo, detalhe }. "danger" impede o fechamento. */
function conferencias(n) {
  const c = calculo(n);
  const q = quadroGerencial(n);
  const r = [];
  const add = (ok, tipo, titulo, detalhe) => r.push({ tipo: ok ? 'success' : tipo, titulo, detalhe });

  const dif = centavos(c.contratado - contrato.valorContratual);
  add(Math.abs(dif) < 0.01, 'danger', 'Soma da planilha = valor do contrato',
    Math.abs(dif) < 0.01 ? reais(c.contratado) : `Diferença de ${reais(dif)} entre a planilha e o valor contratual.`);

  const acima = nos.filter((no) => no.folha && c.qAnt[no.i] + c.qMes[no.i] > no.qtde + 1e-6);
  add(!acima.length, 'danger', 'Nenhum item acima de 100%', acima.length ? `Acima do contratado: ${acima.slice(0, 5).map((x) => x.item).join(', ')}${acima.length > 5 ? '…' : ''}` : 'Todos dentro do contratado.');

  const semItem = Object.keys((medicaoDe(n) || { q: {} }).q).filter((k) => !indicePorItem.has(k));
  if (semItem.length) add(false, 'danger', 'Lançamentos sem item na planilha', semItem.slice(0, 5).join(', '));

  const medidos = nos.filter((no) => no.folha && c.qMes[no.i] !== 0).length;
  add(medidos > 0, 'warning', 'Itens medidos no mês', medidos ? `${medidos} itens, ${reais(c.noMes)}` : 'Nenhum item lançado neste BM.');

  const vistas = new Map();
  const repetidas = [];
  notas.forEach((x) => {
    const k = `${normalizarTexto(x.fornecedor)}|${String(x.nf).trim()}`;
    if (vistas.has(k)) repetidas.push(x.nf); else vistas.set(k, x);
  });
  add(!repetidas.length, 'danger', 'Notas fiscais sem repetição', repetidas.length ? `NF repetida: ${repetidas.join(', ')}` : `${notas.length} notas conferidas.`);

  add(q.atual.bruto >= 0, 'danger', 'Faturamento direto menor que a medição', `Medição ${reais(q.atual.servicos)}, faturamento direto ${reais(q.atual.fd)}`);
  if (contrato.fdPrevisto) {
    add(q.acumulado.fd <= contrato.fdPrevisto + 0.005, 'warning', 'Faturamento direto dentro do previsto', `${reais(q.acumulado.fd)} de ${reais(contrato.fdPrevisto)}`);
  }
  add(q.saldoAdiantamento >= -0.005, 'danger', 'Adiantamento não descontado a mais', `Saldo a descontar: ${reais(q.saldoAdiantamento)}`);

  const ajustados = q.linhas.filter((l) => l.n > 0 && Math.abs(-l.desconto - l.descontoCalculado) >= 0.01);
  add(!ajustados.length, 'warning', 'Desconto do adiantamento igual ao calculado', ajustados.length
    ? ajustados.map((l) => `${rotuloBm(l.n)}: informado ${reais(-l.desconto)}, calculado ${reais(l.descontoCalculado)} (diferença de ${reais(-l.desconto - l.descontoCalculado)})`).join('; ')
    : 'Nenhum valor digitado por cima da regra.');
  return r;
}

/** Medicao por CAPEX no BM: contratado, medido, faturamento direto e NF. */
function linhasCapex(n) {
  const c = calculo(n);
  const linhas = capex.map((x) => ({ ...x, contratado: 0, anterior: 0, mes: 0, fdMes: 0, fdAcum: 0 }));
  nos.forEach((no) => {
    const l = no.folha && linhas[no.capex];
    if (!l) return;
    l.contratado += c.total[no.i];
    l.anterior += c.ant[no.i];
    l.mes += c.mes[no.i];
  });
  notas.forEach((x) => {
    const l = linhas.find((y) => y.codigo === x.capex);
    if (!l || x.bm > n) return;
    l.fdAcum += num(x.valor);
    if (x.bm === n) l.fdMes += num(x.valor);
  });
  return linhas.map((l) => ({
    ...l, nfMes: l.mes - l.fdMes, acumulado: l.anterior + l.mes,
    avanco: l.contratado ? (l.anterior + l.mes) / l.contratado : 0, saldo: l.contratado - l.anterior - l.mes,
  }));
}

/* ---- pecas de tela usadas em varias paginas ---- */

function alertaFicticio() {
  return baseDemonstrativa ? criarAlerta({ tipo: 'info', titulo: 'Ambiente de demonstração', mensagem: AVISO_FICTICIO, fechavel: true }) : null;
}

/** Faixa com a escolha do BM e o periodo. */
function faixaBm(extras = []) {
  const m = medicaoDe(bmAtual);
  const campo = h('select', {
    class: 'ctc-select ctc-select--sm ctc-select--emphasis ctc-allow-readonly', 'aria-label': 'Boletim de medição',
    onChange: (e) => { bmAtual = Number(e.target.value); atualizarTela(); },
  }, medicoes.map((x) => h('option', { value: String(x.n), selected: x.n === bmAtual }, `${rotuloBm(x.n)} — ${competencia(x.n)}`)));
  return h('div', { class: 'ctc-filterbar' },
    campo,
    criarBadge({ texto: m.status === 'fechado' ? 'Fechado' : 'Em aberto', variante: m.status === 'fechado' ? 'success' : 'warning' }),
    h('span', { class: 'ctc-text-muted ctc-text-sm' }, `Período: ${periodoDe(bmAtual).texto}`),
    h('span', { class: 'ctc-spacer' }), extras);
}
const semPlanilha = () => (nos.length ? null : criarAlerta({ tipo: 'warning', titulo: 'Planilha contratual vazia', mensagem: 'Saia e use Importar para abrir a base JSON com a planilha do contrato.' }));


/* =============================================================================
   03. EXCEL: LEITURA E GERACAO (sem biblioteca externa)
   ========================================================================== */

const leU16 = (b, o) => b[o] | (b[o + 1] << 8);
const leU32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Abre o .xlsx (um arquivo zip) e devolve Map(nome -> Uint8Array). Usa o descompactador do navegador. */
async function abrirZip(arrayBuffer) {
  const b = new Uint8Array(arrayBuffer);
  let fim = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i -= 1) {
    if (leU32(b, i) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) throw new Error('O arquivo não é uma planilha .xlsx válida.');
  const total = leU16(b, fim + 10);
  let p = leU32(b, fim + 16);
  const arquivos = new Map();
  for (let n = 0; n < total; n += 1) {
    if (leU32(b, p) !== 0x02014b50) break;
    const metodo = leU16(b, p + 10);
    const tamanho = leU32(b, p + 20);
    const lenNome = leU16(b, p + 28);
    const lenExtra = leU16(b, p + 30);
    const lenComent = leU16(b, p + 32);
    const local = leU32(b, p + 42);
    const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + lenNome));
    const inicio = local + 30 + leU16(b, local + 26) + leU16(b, local + 28);
    const bruto = b.subarray(inicio, inicio + tamanho);
    arquivos.set(nome, { metodo, bruto });
    p += 46 + lenNome + lenExtra + lenComent;
  }
  const ler = async (nome) => {
    const a = arquivos.get(nome);
    if (!a) return null;
    if (a.metodo === 0) return a.bruto;
    if (a.metodo !== 8) throw new Error('Compactação da planilha não suportada.');
    if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador não lê .xlsx. Atualize o Chrome, Edge ou Safari.');
    const fluxo = new Blob([a.bruto]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(fluxo).arrayBuffer());
  };
  return { nomes: [...arquivos.keys()], ler };
}

const xmlDe = (bytes) => new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
const tags = (no, nome) => [...no.getElementsByTagNameNS('*', nome)];
function colunaDaReferencia(ref) {
  const letras = String(ref || '').replace(/[^A-Z]/gi, '').toUpperCase();
  return [...letras].reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0) - 1;
}


/**
 * Abre um .xlsx / .xlsm e devolve as abas: [{ nome, ler: async () => linhas }].
 * Cada linha e uma lista de valores (texto ou numero).
 */
async function lerAbasExcel(arquivo) {
  const zip = await abrirZip(await arquivo.arrayBuffer());
  const textos = [];
  const ss = await zip.ler('xl/sharedStrings.xml');
  if (ss) tags(xmlDe(ss), 'si').forEach((si) => textos.push(tags(si, 't').map((t) => t.textContent).join('')));
  const wb = await zip.ler('xl/workbook.xml');
  const rels = await zip.ler('xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new Error('O arquivo não é uma planilha do Excel válida.');
  const destinos = new Map(tags(xmlDe(rels), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  return tags(xmlDe(wb), 'sheet').map((folha) => {
    const id = folha.getAttribute('r:id') || folha.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const caminho = `xl/${String(destinos.get(id) || '').replace(/^\/?xl\//, '').replace(/^\//, '')}`;
    return {
      nome: folha.getAttribute('name'),
      ler: async () => {
        const bytes = await zip.ler(caminho);
        if (!bytes) return [];
        return tags(xmlDe(bytes), 'row').map((row) => {
          const valores = [];
          tags(row, 'c').forEach((c) => {
            const col = colunaDaReferencia(c.getAttribute('r'));
            const tipo = c.getAttribute('t');
            const v = tags(c, 'v')[0];
            let valor = '';
            if (tipo === 's') valor = textos[Number(v && v.textContent)] ?? '';
            else if (tipo === 'inlineStr') valor = tags(c, 't').map((t) => t.textContent).join('');
            else if (tipo === 'str' || tipo === 'b' || tipo === 'e') valor = v ? v.textContent : '';
            else valor = v ? Number(v.textContent) : '';
            if (col >= 0) valores[col] = valor;
          });
          return valores;
        });
      },
    };
  });
}

/* .xlsx montado aqui (zip sem compactacao), igual ao Controle de Requisicoes */
const TABELA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = TABELA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function montarZip(arquivos) {
  const enc = new TextEncoder();
  const partes = [];
  const central = [];
  let posicao = 0;
  const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
  const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  arquivos.forEach(({ nome, texto }) => {
    const nomeB = enc.encode(nome);
    const dados = enc.encode(texto);
    const crc = crc32(dados);
    const cab = [...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nomeB.length), ...u16(0)];
    partes.push(new Uint8Array(cab), nomeB, dados);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nomeB.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(posicao)]), nomeB);
    posicao += cab.length + nomeB.length + dados.length;
  });
  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const fim = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(arquivos.length), ...u16(arquivos.length), ...u32(tamCentral), ...u32(posicao), ...u16(0)]);
  return new Blob([...partes, ...central, fim], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Letra da coluna do Excel (0 -> A, 25 -> Z, 26 -> AA). */
function letraColuna(i) {
  let n = i + 1;
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Baixa um arquivo (Blob) com o nome dado. */
function baixarArquivo(blob, nome) {
  const link = h('a', { href: URL.createObjectURL(blob), download: nome });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}


/** Formatos de celula do Excel gerado (ordem = indice em cellXfs). */
const FORMATO_XLSX = { normal: 0, cabecalho: 1, moeda: 2, pct: 3, qtde: 4, titulo: 5, grupo: 6, grupoMoeda: 7, grupoPct: 8, data: 9 };
const ESTILOS_XLSX = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="1"><numFmt numFmtId="170" formatCode="0.000000"/></numFmts>'
  + '<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="14"/><color rgb="FF1E3A5F"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts>'
  + '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDBE4F0"/></patternFill></fill></fills>'
  + '<borders count="2"><border/><border><left/><right/><top/><bottom><color rgb="FFCBD5E1"/></bottom></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="10">'
  + [[0, 0, 0], [0, 1, 2], [4, 0, 0], [10, 0, 0], [170, 0, 0], [0, 2, 0], [0, 3, 3], [4, 3, 3], [10, 3, 3], [14, 0, 0]]
    .map(([f, fonte, fundo]) => `<xf numFmtId="${f}" fontId="${fonte}" fillId="${fundo}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"${fonte === 1 ? ' applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' : '/>'}`).join('')
  + '</cellXfs></styleSheet>';

const serialExcel = (iso) => {
  const [a, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  return a && m && d ? Math.round((Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000) : '';
};

/**
 * Monta um .xlsx com varias abas.
 * abas: [{ nome, larguras: [n], congelar: linhas fixas no topo, linhas: [{ nivel, celulas: [[valor, formato] | valor] }] }]
 */
function gerarXlsxAbas(abas) {
  const esc = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const celula = (ref, c) => {
    const [v, f = 'normal'] = Array.isArray(c) ? c : [c];
    const s = FORMATO_XLSX[f];
    if (v == null || v === '') return s ? `<c r="${ref}" s="${s}"/>` : '';
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  const folha = (aba) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetPr><outlinePr summaryBelow="0"/><pageSetUpPr fitToPage="1"/></sheetPr>'
    + `<sheetViews><sheetView showGridLines="0" workbookViewId="0">${aba.congelar ? `<pane ySplit="${aba.congelar}" topLeftCell="A${aba.congelar + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews>`
    + `<cols>${aba.larguras.map((l, i) => `<col min="${i + 1}" max="${i + 1}" width="${l}" customWidth="1"/>`).join('')}</cols><sheetData>`
    + aba.linhas.map((l, k) => `<row r="${k + 1}"${l.nivel ? ` outlineLevel="${Math.min(7, l.nivel)}"` : ''}>${l.celulas.map((c, i) => celula(`${letraColuna(i)}${k + 1}`, c)).join('')}</row>`).join('')
    + '</sheetData><pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
  const ns = 'http://schemas.openxmlformats.org';
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const rel = `${ns}/officeDocument/2006/relationships`;
  return montarZip([
    { nome: '[Content_Types].xml', texto: `${xml}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>${abas.map((a, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.worksheet+xml"/>`).join('')}</Types>` },
    { nome: '_rels/.rels', texto: `${xml}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { nome: 'xl/workbook.xml', texto: `${xml}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${abas.map((a, i) => `<sheet name="${esc(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { nome: 'xl/_rels/workbook.xml.rels', texto: `${xml}<Relationships xmlns="${ns}/package/2006/relationships">${abas.map((a, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>` },
    { nome: 'xl/styles.xml', texto: ESTILOS_XLSX },
    ...abas.map((a, i) => ({ nome: `xl/worksheets/sheet${i + 1}.xml`, texto: folha(a) })),
  ]);
}

/** Exporta o boletim do BM: RESUMO, BMM, FTD, GLOSA TECNICA e CAPEX. */
function exportarBoletim(n) {
  const c = calculo(n);
  const q = quadroGerencial(n);
  const cab = (titulos) => ({ celulas: titulos.map((t) => [t, 'cabecalho']) });
  const topo = (titulo) => [
    { celulas: [[titulo, 'titulo']] },
    { celulas: [`${contrato.projeto} | ${rotuloBm(n)} | Período: ${periodoDe(n).texto}`] },
    { celulas: [] },
  ];
  const resumo = {
    nome: 'RESUMO', larguras: [8, 13, 18, 18, 14, 14, 18, 18, 17, 18, 14, 16, 16, 18], congelar: 4,
    linhas: [
      ...topo('QUADRO RESUMO GERENCIAL'),
      cab(['Nº MED.', 'Competência', 'Adiantamento', 'Medição Serviços', 'Aditivos', 'Reajuste', 'Faturamento Direto', 'Valor Bruto (NF)', 'Retenção Contratual', 'Desconto Adiantamento', 'Glosa Técnica', 'Retenção: ISS', 'Retenção: INSS', 'Valor Líquido']),
      ...q.linhas.map((l) => ({ celulas: [l.n, l.n ? competencia(l.n) : '', ...['adiantamento', 'servicos', 'aditivos', 'reajuste', 'fd', 'bruto', 'retencao', 'desconto', 'glosa', 'iss', 'inss', 'liquido'].map((k) => [l[k], 'moeda'])] })),
      { celulas: [['ACUM.', 'grupo'], ['', 'grupo'], ...['adiantamento', 'servicos', 'aditivos', 'reajuste', 'fd', 'bruto', 'retencao', 'desconto', 'glosa', 'iss', 'inss', 'liquido'].map((k) => [q.acumulado[k], 'grupoMoeda'])] },
      { celulas: [] },
      ...[['Valor do contrato', q.contratual], ['Medido acumulado', q.acumulado.servicos], ['Saldo contratual', q.saldoContratual], ['Valor a faturar (NF deste BM)', q.atual.bruto], ['Valor líquido a pagar neste BM', q.atual.liquido], ['Saldo de adiantamento a descontar', q.saldoAdiantamento]]
        .map(([t, v]) => ({ celulas: ['', '', [t, 'grupo'], [v, 'grupoMoeda']] })),
      { celulas: [] },
      ...ASSINANTES.map(([k, t]) => ({ celulas: ['', '', [t, 'grupo'], contrato.assinantes[k] || ''] })),
    ],
  };
  const bmm = {
    nome: 'BMM', larguras: [12, 7, 18, 60, 8, 7, 16, 18, 13, 13, 13, 18, 18, 10, 18, 10, 13, 18], congelar: 4,
    linhas: [
      ...topo('BOLETIM DE MEDIÇÃO MENSAL'),
      cab(['CRONOGRAMA', 'NÍVEL', 'ITEM', 'DISCRIMINAÇÃO DOS SERVIÇOS', 'QTDE', 'UNID.', 'PREÇO UNITÁRIO', 'PREÇO TOTAL', 'QTD ACUM. ANTERIOR', 'QTD NO MÊS', 'QTD ACUM. ATUAL', 'R$ ACUM. ANTERIOR', 'R$ NO MÊS', '% NO MÊS', 'R$ ACUM. ATUAL', '% TOTAL', 'SALDO QUANT.', 'SALDO VALOR']),
      ...nos.map((no) => {
        const i = no.i;
        const acum = c.ant[i] + c.mes[i];
        const f = no.folha ? ['normal', 'moeda', 'pct'] : ['grupo', 'grupoMoeda', 'grupoPct'];
        const qtd = (v) => (no.folha ? [v, 'qtde'] : ['', 'grupo']);
        return {
          nivel: no.nivel,
          celulas: [[no.idP6, f[0]], [no.nivel, f[0]], [no.item, f[0]], [no.descricao, f[0]], [no.folha ? no.qtde : '', f[0]], [no.unidade, f[0]], [no.folha ? no.preco : '', f[1]], [c.total[i], f[1]],
            qtd(c.qAnt[i]), qtd(c.qMes[i]), qtd(c.qAnt[i] + c.qMes[i]), [c.ant[i], f[1]], [c.mes[i], f[1]], [c.total[i] ? c.mes[i] / c.total[i] : 0, f[2]], [acum, f[1]], [c.total[i] ? acum / c.total[i] : 0, f[2]],
            qtd(no.qtde - c.qAnt[i] - c.qMes[i]), [c.total[i] - acum, f[1]]],
        };
      }),
    ],
  };
  const ftd = {
    nome: 'FTD', larguras: [28, 34, 12, 40, 14, 13, 18], congelar: 4,
    linhas: [
      ...topo('FATURAMENTO DIRETO'),
      cab(['CAPEX', 'ITEM', 'DESCONTO BM', 'FORNECEDOR', 'NOTA FISCAL', 'EMISSÃO', 'VR. TOTAL']),
      ...notas.filter((x) => x.bm <= n).sort((x, y) => x.bm - y.bm).map((x) => ({ celulas: [x.capex, x.descricao, x.bm, x.fornecedor, x.nf, [serialExcel(x.emissao), 'data'], [num(x.valor), 'moeda']] })),
      { celulas: [['TOTAL', 'grupo'], ['', 'grupo'], ['', 'grupo'], ['', 'grupo'], ['', 'grupo'], ['', 'grupo'], [q.acumulado.fd, 'grupoMoeda']] },
    ],
  };
  const glosa = {
    nome: 'GLOSA TÉCNICA', larguras: [12, 50, 14, 18, 60], congelar: 4,
    linhas: [
      ...topo('GLOSA TÉCNICA'),
      cab(['BM', 'DESCRIÇÃO', 'PONDERAÇÃO', 'VALOR', 'DETALHE / JUSTIFICATIVA']),
      ...glosas.filter((x) => x.bm <= n).map((x) => ({ celulas: [x.bm, x.descricao, x.ponderacao, [num(x.valor), 'moeda'], x.justificativa] })),
    ],
  };
  const abaCapex = {
    nome: 'CAPEX', larguras: [28, 60, 18, 18, 18, 18, 18, 10, 18], congelar: 4,
    linhas: [
      ...topo('MEDIÇÃO POR CAPEX'),
      cab(['CÓDIGO', 'CAPEX', 'CONTRATADO', 'MEDIDO NO MÊS', 'FATURAMENTO DIRETO NO MÊS', 'NF NO MÊS', 'MEDIDO ACUMULADO', '% TOTAL', 'SALDO']),
      ...linhasCapex(n).map((l) => ({ celulas: [l.codigo, l.nome, [l.contratado, 'moeda'], [l.mes, 'moeda'], [l.fdMes, 'moeda'], [l.nfMes, 'moeda'], [l.acumulado, 'moeda'], [l.avanco, 'pct'], [l.saldo, 'moeda']] })),
    ],
  };
  baixarArquivo(gerarXlsxAbas([resumo, bmm, ftd, glosa, abaCapex]), `boletim-medicao-${rotuloBm(n).replace(' ', '')}.xlsx`);
  toast.sucesso('Excel gerado', `${rotuloBm(n)}: abas RESUMO, BMM, FTD, GLOSA TÉCNICA e CAPEX.`);
}


/* =============================================================================
   04. PAGINA: PAINEL E CONFERENCIAS
   ========================================================================== */

function painelConferencias(n) {
  const todas = conferencias(n);
  const pendentes = todas.filter((x) => x.tipo !== 'success');
  return criarPainel({
    titulo: 'Conferências do boletim', icone: 'escudo',
    tag: pendentes.length ? `${pendentes.length} para revisar` : 'Tudo certo',
    conteudo: h('div', { class: 'ctc-stack' },
      pendentes.map((x) => criarAlerta({ tipo: x.tipo, titulo: x.titulo, mensagem: x.detalhe })),
      todas.filter((x) => x.tipo === 'success').map((x) => h('div', { class: 'ctc-cluster ctc-text-sm' },
        criarBadge({ texto: 'OK', variante: 'success' }), h('strong', {}, x.titulo), h('span', { class: 'ctc-text-muted' }, x.detalhe)))),
  }).elemento;
}

function paginaPainel(app) {
  const c = calculo(bmAtual);
  const q = quadroGerencial(bmAtual);
  const a = q.atual;
  const maiores = nos.filter((no) => no.folha && c.mes[no.i] > 0).sort((x, y) => c.mes[y.i] - c.mes[x.i]).slice(0, 10);
  const porCapex = linhasCapex(bmAtual).filter((l) => l.mes > 0).sort((x, y) => y.mes - x.mes);
  return [
    alertaFicticio(), semPlanilha(),
    faixaBm([criarBotao({ texto: 'Exportar Excel', icone: 'excel', onClick: () => exportarBoletim(bmAtual) })]),
    h('div', { class: 'ctc-grid ctc-grid--4' },
      criarKpi({ rotulo: 'Medição do mês', valor: a.servicos, formato: 'moeda', icone: 'moeda', solido: true, sub: `${pct(c.contratado ? a.servicos / c.contratado : 0)} do contrato` }).elemento,
      criarKpi({ rotulo: 'Valor da NF', valor: a.bruto, formato: 'moeda', icone: 'documento', sub: `Faturamento direto: ${reais(a.fd)}` }).elemento,
      criarKpi({ rotulo: 'Líquido a receber', valor: a.liquido, formato: 'moeda', icone: 'sucesso', variante: 'success', sub: 'Depois do adiantamento e das retenções' }).elemento,
      criarKpi({ rotulo: 'Saldo contratual', valor: q.saldoContratual, formato: 'moeda', icone: 'caixa', sub: `de ${reais(q.contratual)}` }).elemento),
    h('div', { class: 'ctc-grid ctc-grid--3' },
      criarKpi({ rotulo: 'Medido acumulado', valor: c.acumulado, formato: 'moeda', sub: `${pct(c.contratado ? c.acumulado / c.contratado : 0)} do contrato`, progresso: { percentual: c.contratado ? (c.acumulado / c.contratado) * 100 : 0 } }).elemento,
      criarKpi({ rotulo: 'Faturamento direto acumulado', valor: q.acumulado.fd, formato: 'moeda', sub: `Previsto: ${reais(contrato.fdPrevisto)}`, progresso: { percentual: contrato.fdPrevisto ? (q.acumulado.fd / contrato.fdPrevisto) * 100 : 0 } }).elemento,
      criarKpi({ rotulo: 'Adiantamento a descontar', valor: q.saldoAdiantamento, formato: 'moeda', sub: `Adiantamento total: ${reais(q.adiantamento)}`, progresso: { percentual: q.adiantamento ? (-q.acumulado.desconto / q.adiantamento) * 100 : 0 } }).elemento),
    h('div', { class: 'ctc-grid ctc-grid--2' },
      criarPainel({ titulo: 'Medição por boletim', icone: 'barras', conteudo: criarBarras({ formato: 'moeda', itens: q.linhas.filter((l) => l.n > 0).map((l) => ({ rotulo: `${rotuloBm(l.n)} · ${competencia(l.n)}`, valor: l.servicos })) }) }).elemento,
      criarPainel({ titulo: 'Medido no mês por CAPEX', icone: 'camadas', conteudo: porCapex.length ? criarBarras({ formato: 'moeda', itens: porCapex.map((l) => ({ rotulo: l.nome, valor: l.mes })) }) : h('p', { class: 'ctc-text-muted' }, 'Nenhum valor medido neste BM.') }).elemento),
    painelConferencias(bmAtual),
    criarPainel({
      titulo: 'Maiores itens do mês', icone: 'tabela', semEspaco: true,
      acoes: [{ texto: 'Ver o boletim', onClick: () => app.navegar('boletim') }],
      conteudo: criarTabela({
        altura: 'auto', compacta: true,
        dados: maiores.map((no) => ({ item: no.item, descricao: no.descricao, pmes: c.total[no.i] ? c.mes[no.i] / c.total[no.i] : 0, mes: c.mes[no.i] })),
        colunas: [
          { campo: 'item', titulo: 'Item', ordenavel: false }, { campo: 'descricao', titulo: 'Serviço', ordenavel: false },
          { campo: 'pmes', titulo: '% no mês', tipo: 'numero', formatar: (v) => pct(v), ordenavel: false },
          { campo: 'mes', titulo: 'R$ no mês', tipo: 'moeda', ordenavel: false },
        ],
        vazio: { titulo: 'Nenhum item medido neste BM' },
      }).elemento,
    }).elemento,
  ];
}


/* =============================================================================
   05. PAGINA: BOLETIM (planilha do BM, em arvore)
   ========================================================================== */

const visaoBoletim = { modo: 'mes', busca: '', abertos: new Set(), fechados: new Set() };
const LIMITE_SEM_PAGINA = 400;
const VARIANTE_NIVEL = ['level-1', 'level-2', 'level-3'];

/** Linhas visiveis da arvore, com os filtros e os titulos abertos. */
function linhasBoletim(c) {
  const termo = normalizarTexto(visaoBoletim.busca);
  const filtrado = Boolean(termo) || visaoBoletim.modo === 'mes';
  const mostrar = new Uint8Array(nos.length);
  if (filtrado) {
    nos.forEach((no) => {
      if (!no.folha) return;
      if (visaoBoletim.modo === 'mes' && c.qMes[no.i] === 0) return;
      if (termo && !normalizarTexto(`${no.item} ${no.descricao} ${no.idP6}`).includes(termo)) return;
      for (let i = no.i; i >= 0 && !mostrar[i]; i = nos[i].pai) mostrar[i] = 1;
    });
  }
  /* filtrado: tudo aberto, menos o que a pessoa recolheu; planilha inteira: so os primeiros niveis */
  const aberto = (no) => (filtrado ? !visaoBoletim.fechados.has(no.item) : no.nivel < 1 || visaoBoletim.abertos.has(no.item));
  const visivel = new Uint8Array(nos.length);
  return nos.filter((no) => {
    const pai = no.pai < 0 ? null : nos[no.pai];
    visivel[no.i] = !pai || (visivel[pai.i] && aberto(pai)) ? 1 : 0;
    return visivel[no.i] && (!filtrado || mostrar[no.i]);
  }).map((no) => {
    const i = no.i;
    const acum = c.ant[i] + c.mes[i];
    const t = c.total[i];
    return {
      no, item: no.item, descricao: no.descricao, idP6: no.idP6, total: t, ant: c.ant[i], mes: c.mes[i], pmes: t ? c.mes[i] / t : 0,
      acum, pacum: t ? acum / t : 0, saldo: t - acum, aberto: !no.folha && aberto(no),
    };
  });
}

function paginaBoletim() {
  const area = h('div');
  const meta = h('span', { class: 'ctc-text-muted ctc-text-sm' });
  visaoBoletim.busca = '';
  const dinheiro = (campo, titulo) => ({ campo, titulo, tipo: 'moeda', ordenavel: false, formatar: (v) => reais(v) });
  function desenhar() {
    const linhas = linhasBoletim(calculo(bmAtual));
    meta.textContent = `${formatarNumero(linhas.length, 0)} linhas · clique num título para abrir ou recolher e num item para ver o histórico`;
    area.replaceChildren(criarTabela({
      dados: linhas, porPagina: linhas.length > LIMITE_SEM_PAGINA ? 200 : 0, compacta: true, altura: 'full',
      linhaVariante: (l) => (l.no.folha ? null : (VARIANTE_NIVEL[l.no.nivel] || 'subtotal')),
      onLinhaClick: (l) => {
        if (l.no.folha) { abrirHistoricoItem(l.no); return; }
        const conjunto = visaoBoletim.busca || visaoBoletim.modo === 'mes' ? visaoBoletim.fechados : visaoBoletim.abertos;
        if (conjunto.has(l.item)) conjunto.delete(l.item); else conjunto.add(l.item);
        desenhar();
      },
      vazio: { titulo: visaoBoletim.modo === 'mes' ? 'Nenhum item medido neste BM' : 'Nenhum item encontrado' },
      colunas: [
        { campo: 'item', titulo: 'Item', fixa: true, ordenavel: false, render: (v, l) => (l.no.folha ? v : `${l.aberto ? '▾' : '▸'} ${v}`) },
        { campo: 'descricao', titulo: 'Discriminação dos serviços', ordenavel: false },
        { campo: 'idP6', titulo: 'ID P6', ordenavel: false, formatar: (v) => v || '' },
        dinheiro('total', 'Preço total'), dinheiro('ant', 'Acum. anterior'), dinheiro('mes', 'No mês'),
        { campo: 'pmes', titulo: '% mês', tipo: 'numero', ordenavel: false, formatar: (v) => pct(v) },
        dinheiro('acum', 'Acum. atual'),
        { campo: 'pacum', titulo: '% total', tipo: 'numero', ordenavel: false, formatar: (v) => pct(v) },
        dinheiro('saldo', 'Saldo'),
      ],
    }).elemento);
  }
  const filtros = criarBarraFiltros({
    busca: { placeholder: 'Pesquisar item, serviço ou ID do P6...' },
    extras: [
      { texto: 'Abrir tudo', icone: 'mais', onClick: () => { visaoBoletim.fechados.clear(); nos.forEach((no) => { if (!no.folha) visaoBoletim.abertos.add(no.item); }); desenhar(); } },
      { texto: 'Recolher', icone: 'retornar', onClick: () => { visaoBoletim.abertos.clear(); visaoBoletim.fechados = new Set(nos.filter((no) => !no.folha && no.nivel >= 1).map((no) => no.item)); desenhar(); } },
    ],
    onMudar: ({ busca }) => { visaoBoletim.busca = busca; desenhar(); },
  });
  const modo = criarSegmentado({
    opcoes: [{ valor: 'mes', texto: 'Só o medido no mês' }, { valor: 'tudo', texto: 'Planilha inteira' }],
    valor: visaoBoletim.modo, rotulo: 'O que mostrar',
    onMudar: (v) => { visaoBoletim.modo = v; desenhar(); },
  });
  desenhar();
  return [
    alertaFicticio(), semPlanilha(),
    faixaBm([
      criarBotao({ texto: 'Imprimir / PDF', icone: 'relatorio', variante: 'outline', onClick: () => window.print() }),
      criarBotao({ texto: 'Exportar Excel', icone: 'excel', onClick: () => exportarBoletim(bmAtual) }),
    ]),
    h('div', { class: 'ctc-toolbar' }, modo.elemento, meta),
    filtros.elemento,
    criarPainel({ titulo: `Boletim de medição — ${rotuloBm(bmAtual)} · ${periodoDe(bmAtual).texto}`, icone: 'tabela', semEspaco: true, conteudo: area }).elemento,
  ];
}

/** Quanto foi medido do item em cada BM. */
function abrirHistoricoItem(no) {
  let acumulado = 0;
  const linhas = medicoes.map((m) => {
    const q = num(m.q[no.item]);
    acumulado += q;
    return { bm: rotuloBm(m.n), competencia: competencia(m.n), p: no.qtde ? q / no.qtde : 0, valor: q * no.preco, pacum: no.qtde ? acumulado / no.qtde : 0 };
  });
  criarModal({
    titulo: `${no.item} — ${no.descricao}`, tamanho: 'lg', destruirAoFechar: true,
    conteudo: [
      h('p', { class: 'ctc-text-muted' }, `ID do P6: ${no.idP6 || '—'} · Preço: ${reais(no.qtde * no.preco)} · CAPEX: ${(capex[no.capex] || {}).nome || '—'}`),
      criarTabela({
        dados: linhas, altura: 'auto', compacta: true,
        colunas: [
          { campo: 'bm', titulo: 'BM', ordenavel: false }, { campo: 'competencia', titulo: 'Competência', ordenavel: false },
          { campo: 'p', titulo: '% no mês', tipo: 'numero', formatar: (v) => pct(v), ordenavel: false },
          { campo: 'valor', titulo: 'R$ no mês', tipo: 'moeda', ordenavel: false, total: 'soma' },
          { campo: 'pacum', titulo: '% acumulado', tipo: 'numero', formatar: (v) => pct(v), ordenavel: false },
        ],
      }).elemento,
    ],
    acoes: [{ texto: 'Fechar', variante: 'primary' }],
  }).abrir();
}


/* =============================================================================
   06. PAGINA: LANCAR MEDICAO E IMPORTACAO DO P6
   ========================================================================== */

const visaoLancar = { situacao: 's_saldo' };
const textoPct = (v) => formatarNumero(v * 100, 4);

function linhaLancamento(no, c) {
  const base = no.qtde || 1;
  const ant = c.qAnt[no.i] / base;
  const mes = c.qMes[no.i] / base;
  const incompleto = ant + mes < 1 - 1e-6;
  return {
    no, item: no.item, descricao: no.descricao, idP6: no.idP6, grupo: no.pai >= 0 ? nos[no.pai].descricao : '',
    capex: (capex[no.capex] || {}).nome || '', preco: no.qtde * no.preco, ant, mes, acum: ant + mes, valor: c.mes[no.i],
    s_mes: mes > 0 ? 'sim' : '', s_saldo: incompleto ? 'sim' : '', s_andamento: incompleto && ant + mes > 0 ? 'sim' : '',
  };
}

function paginaLancar() {
  const editavel = podeLancar(bmAtual);
  const total = h('strong', {});
  const atualizarTotal = () => { total.textContent = `Total do ${rotuloBm(bmAtual)}: ${reais(calculo(bmAtual).noMes)}`; };
  const inicial = calculo(bmAtual);
  const linhas = nos.filter((no) => no.folha && no.preco > 0).map((no) => linhaLancamento(no, inicial));
  let tabela = null;
  let filtros = null;
  let avancar = false;

  function gravar(linha, campo, alvo) {
    const recusar = (titulo, mensagem) => { alvo.value = textoPct(linha[campo]); avancar = false; toast.erro(titulo, mensagem); };
    const digitado = paraNumero(alvo.value);
    if (digitado == null) { recusar('Valor inválido', 'Digite um percentual, por exemplo 12,5.'); return; }
    const mes = campo === 'acum' ? digitado / 100 - linha.ant : digitado / 100;
    if (mes < -1e-9) { recusar('Abaixo do já medido', `O item já tem ${pct(linha.ant)} medidos em BMs anteriores.`); return; }
    if (linha.ant + mes > 1 + 1e-9) { recusar('Passa de 100%', `Saldo do item: ${pct(1 - linha.ant)}.`); return; }
    gravarQuantidade(bmAtual, linha.item, Math.max(0, mes) * (linha.no.qtde || 1));
    marcarMudanca();
    Object.assign(linha, linhaLancamento(linha.no, calculo(bmAtual)));
    const tr = alvo.closest('tr');
    tr.querySelectorAll('input[data-campo]').forEach((el) => { el.value = textoPct(linha[el.dataset.campo]); });
    tr.querySelector('[data-valor]').textContent = reais(linha.valor);
    atualizarTotal();
    if (avancar) {
      avancar = false;
      const campos = [...tabela.elemento.querySelectorAll(`input[data-campo="${campo}"]`)];
      const proximo = campos[campos.indexOf(alvo) + 1];
      if (proximo) proximo.focus();
    }
  }

  const campoPct = (campo) => (v, linha) => {
    if (!editavel) return pct(v, 4);
    return h('input', {
      class: 'ctc-input ctc-input--sm ctc-input--num ctc-input--editable', inputmode: 'decimal', value: textoPct(v),
      'aria-label': `${campo === 'mes' ? '% no mês' : '% acumulado'} do item ${linha.item}`, dataset: { campo },
      onFocus: (e) => e.target.select(),
      onKeydown: (e) => { if (e.key === 'Enter') { avancar = true; e.target.blur(); avancar = false; } },
      onChange: (e) => gravar(linha, campo, e.target),
    });
  };

  tabela = criarTabela({
    dados: linhas, porPagina: 50, compacta: true, altura: 'full', camposBusca: ['item', 'descricao', 'idP6', 'grupo'],
    onAtualizar: ({ filtrados }) => filtros && filtros.definirMeta(`${formatarNumero(filtrados, 0)} itens`),
    vazio: { titulo: 'Nenhum item com esses filtros' },
    colunas: [
      { campo: 'item', titulo: 'Item', fixa: true, ordenavel: false },
      { campo: 'descricao', titulo: 'Serviço', ordenavel: false },
      { campo: 'grupo', titulo: 'Grupo', ordenavel: false },
      { campo: 'idP6', titulo: 'ID P6' },
      { campo: 'preco', titulo: 'Preço total', tipo: 'moeda' },
      { campo: 'ant', titulo: '% anterior', tipo: 'numero', formatar: (v) => pct(v, 4) },
      { campo: 'mes', titulo: '% no mês', tipo: 'numero', render: campoPct('mes') },
      { campo: 'acum', titulo: '% acumulado', tipo: 'numero', render: campoPct('acum') },
      { campo: 'valor', titulo: 'R$ no mês', tipo: 'moeda', render: (v) => h('span', { dataset: { valor: '1' } }, reais(v)) },
    ],
  });
  const aplicar = (estado) => {
    const { situacao, ...resto } = estado.filtros;
    visaoLancar.situacao = situacao || '';
    if (situacao) resto[situacao] = 'sim';
    tabela.atualizarConsulta({ busca: estado.busca, filtros: resto });
  };
  filtros = criarBarraFiltros({
    busca: { placeholder: 'Pesquisar item, serviço, grupo ou ID do P6...' },
    selects: [{ campo: 'capex', rotulo: 'CAPEX', opcoes: capex.map((x) => x.nome) }],
    chips: {
      campo: 'situacao', valor: visaoLancar.situacao,
      opcoes: [{ valor: '', texto: 'Todos' }, { valor: 's_saldo', texto: 'Com saldo' }, { valor: 's_andamento', texto: 'Em andamento' }, { valor: 's_mes', texto: 'Medidos no mês' }],
    },
    onMudar: aplicar,
  });
  aplicar(filtros.obterEstado());
  atualizarTotal();

  return [
    alertaFicticio(), semPlanilha(),
    faixaBm([total, editavel ? criarBotao({ texto: 'Importar avanço do P6', icone: 'importar', variante: 'primary', onClick: () => escolherAvancoP6(bmAtual) }) : null]),
    editavel ? null : criarAlerta({ tipo: 'info', titulo: 'Somente consulta', mensagem: bmAberto(bmAtual) ? 'Seu perfil não edita a medição.' : `O ${rotuloBm(bmAtual)} está fechado. Para corrigir, reabra em Boletins.` }),
    filtros.elemento,
    criarPainel({ titulo: 'Lançamento por item', icone: 'editar', semEspaco: true, conteudo: tabela.elemento }).elemento,
  ];
}

/* ---- Importacao do avanco fisico do P6 ---- */

/** Procura, nas abas do arquivo, o cabecalho com o ID da atividade e o avanco fisico. */
async function extrairAvanco(arquivo) {
  const abas = await lerAbasExcel(arquivo);
  const prioridade = (a) => (/avan|p6/i.test(a.nome) ? 0 : 1);
  for (const aba of [...abas].sort((x, y) => prioridade(x) - prioridade(y))) {
    const linhas = await aba.ler();
    for (let k = 0; k < Math.min(linhas.length, 30); k += 1) {
      const cab = [...linhas[k]].map((v) => normalizarTexto(v ?? ''));
      const colId = cab.findIndex((t) => t === 'id da atividade' || t === 'activity id');
      const colPct = cab.findIndex((t) => t.startsWith('avanco fisico') || /% (complete|concluid)/.test(t));
      if (colId >= 0 && colPct >= 0) {
        const avancos = new Map();
        linhas.slice(k + 1).forEach((l) => {
          const id = String(l[colId] ?? '').trim();
          if (!id) return;
          let v = num(paraNumero(l[colPct]));
          /* mesma regra da planilha: acima de 1 (ou com o sinal %) esta em percentual */
          if (v > 1 || String(l[colPct]).includes('%')) v /= 100;
          avancos.set(id, { v, nome: String(l[colId + 1] ?? '').trim() });
        });
        if (avancos.size) return { aba: aba.nome, avancos };
      }
    }
  }
  throw new Error('Não encontrei uma aba com as colunas "ID da atividade" e "Avanço Físico (%)".');
}

const SITUACAO_P6 = {
  alterado: ['Muda o lançamento', 'info'], ok: ['Igual ao lançado', 'success'],
  abaixo: ['Abaixo do já medido (mantido)', 'warning'], fora: ['ID fora da planilha', 'danger'],
};

/** Compara o avanco do P6 com o BM. Quantidade do mes = avanco acumulado − medido antes, nunca negativa. */
function compararAvanco(n, avancos) {
  const c = calculo(n);
  return [...avancos].map(([id, { v, nome }]) => {
    const i = indicePorP6.get(id);
    if (i === undefined) return { id, item: '', descricao: nome, avanco: v, ant: 0, atual: 0, novo: 0, valor: 0, situacao: 'fora' };
    const no = nos[i];
    const acumulado = Math.min(v * no.qtde, no.qtde);
    const novo = Math.max(0, arred6(acumulado - c.qAnt[i]));
    let situacao = 'ok';
    if (Math.abs(novo - c.qMes[i]) > 1e-6) situacao = 'alterado';
    else if (acumulado < c.qAnt[i] - 1e-6) situacao = 'abaixo';
    return { id, item: no.item, descricao: no.descricao, avanco: v, ant: c.qAnt[i], atual: c.qMes[i], novo, valor: novo * no.preco, situacao };
  });
}

function escolherAvancoP6(n) {
  const entrada = h('input', { type: 'file', accept: '.xlsx,.xlsm', class: 'ctc-hidden' });
  entrada.addEventListener('change', async () => {
    const arquivo = entrada.files && entrada.files[0];
    entrada.remove();
    if (!arquivo) return;
    toast.info('Lendo o cronograma', arquivo.name);
    try {
      const { aba, avancos } = await extrairAvanco(arquivo);
      abrirConferenciaP6(n, avancos, `${arquivo.name} · aba ${aba}`);
    } catch (erro) {
      toast.erro('Não consegui ler o cronograma', erro.message || String(erro));
    }
  });
  document.body.append(entrada);
  entrada.click();
}

function abrirConferenciaP6(n, avancos, origem) {
  const linhas = compararAvanco(n, avancos);
  const contar = (s) => linhas.filter((l) => l.situacao === s).length;
  const mudam = linhas.filter((l) => l.situacao === 'alterado');
  const semLancamento = mudam.filter((l) => l.atual === 0);
  const semP6 = nos.filter((no) => no.folha && no.preco > 0 && !avancos.has(no.idP6)).length;
  const fracao = (campo, titulo) => ({ campo, titulo, tipo: 'numero', formatar: (v) => pct(v, 4) });
  const tabela = criarTabela({
    dados: linhas, porPagina: 50, compacta: true, altura: 'auto', camposBusca: ['id', 'item', 'descricao'],
    vazio: { titulo: 'Nenhuma linha nesta situação' },
    colunas: [
      { campo: 'id', titulo: 'ID P6' }, { campo: 'item', titulo: 'Item' }, { campo: 'descricao', titulo: 'Serviço' },
      fracao('avanco', 'Avanço P6'), fracao('ant', 'Anterior'), fracao('atual', 'Lançado'), fracao('novo', 'Novo'),
      { campo: 'valor', titulo: 'R$ no mês', tipo: 'moeda', total: 'soma' },
      { campo: 'situacao', titulo: 'Situação', render: (v) => criarBadge({ texto: SITUACAO_P6[v][0], variante: SITUACAO_P6[v][1] }) },
    ],
  });
  const filtros = criarBarraFiltros({
    busca: { placeholder: 'Pesquisar...' },
    chips: {
      campo: 'situacao', valor: mudam.length ? 'alterado' : '',
      opcoes: [{ valor: '', texto: `Todas (${linhas.length})` }, ...Object.entries(SITUACAO_P6).map(([valor, [texto]]) => ({ valor, texto: `${texto} (${contar(valor)})` }))],
    },
    onMudar: (estado) => tabela.atualizarConsulta(estado),
  });
  tabela.atualizarConsulta(filtros.obterEstado());
  const aplicar = (quais) => {
    quais.forEach((l) => gravarQuantidade(n, l.item, l.novo));
    registrarAlteracao();
    toast.sucesso('Avanço aplicado', `Itens atualizados no ${rotuloBm(n)}: ${quais.length}. Total: ${reais(calculo(n).noMes)}`);
  };
  criarModal({
    titulo: `Conferir avanço do P6 — ${rotuloBm(n)}`, tamanho: 'xl', destruirAoFechar: true, fecharAoClicarFora: false,
    conteudo: h('div', { class: 'ctc-stack' },
      h('p', { class: 'ctc-text-muted' }, origem),
      h('div', { class: 'ctc-grid ctc-grid--3' },
        criarKpi({ rotulo: 'Medição pelo P6', valor: linhas.reduce((s, l) => s + l.valor, 0), formato: 'moeda' }).elemento,
        criarKpi({ rotulo: 'Lançado hoje no BM', valor: calculo(n).noMes, formato: 'moeda' }).elemento,
        criarKpi({ rotulo: 'Itens que mudam', valor: mudam.length, formato: 'numero', sub: `${semP6} itens da planilha não estão no arquivo` }).elemento),
      filtros.elemento, tabela.elemento),
    acoes: [
      { texto: 'Cancelar', variante: 'outline' },
      semLancamento.length && semLancamento.length < mudam.length ? { texto: `Só os sem lançamento (${semLancamento.length})`, variante: 'outline', onClick: () => aplicar(semLancamento) } : null,
      { texto: mudam.length ? `Aplicar mudanças (${mudam.length})` : 'Nada a aplicar', variante: 'primary', onClick: () => { if (mudam.length) aplicar(mudam); } },
    ].filter(Boolean),
  }).abrir();
}


/* =============================================================================
   07. PAGINAS: FATURAMENTO DIRETO E GLOSA TECNICA
   ========================================================================== */

const opcoesBm = () => medicoes.filter((m) => m.status !== 'fechado').map((m) => ({ valor: m.n, texto: `${rotuloBm(m.n)} — ${competencia(m.n)}` }));
const bmSugerido = () => (bmAberto(bmAtual) ? bmAtual : opcoesBm()[0].valor);
function semBmAberto() {
  if (opcoesBm().length) return false;
  toast.aviso('Nenhum BM em aberto', 'Abra ou reabra um boletim em Boletins.');
  return true;
}
function avisarSomenteConsulta(n) {
  toast.info('Somente consulta', bmAberto(n) ? 'Seu perfil não edita este registro.' : `O ${rotuloBm(n)} está fechado.`);
}

/** Janela de cadastro com formulario (nota, glosa, ajustes do BM). aoSalvar devolve false para continuar aberta. */
function abrirFormulario({ titulo, campos, aoSalvar, aoExcluir }) {
  let modal = null;
  const formulario = criarFormulario({
    campos, semBotoes: true,
    onEnviar: (valores) => {
      if (aoSalvar(valores, formulario) === false) return;
      modal.fechar();
      registrarAlteracao();
    },
  });
  modal = criarModal({
    titulo, destruirAoFechar: true, conteudo: formulario.elemento,
    acoes: [
      aoExcluir ? {
        texto: 'Excluir', variante: 'danger', fechar: false,
        onClick: async () => {
          if (!(await confirmar({ titulo: 'Excluir registro?', mensagem: 'Esta ação não pode ser desfeita.', textoConfirmar: 'Excluir', perigo: true }))) return;
          aoExcluir();
          modal.fechar();
          registrarAlteracao();
        },
      } : null,
      { texto: 'Cancelar', variante: 'outline' },
      { texto: 'Salvar', variante: 'primary', fechar: false, onClick: () => formulario.enviar() },
    ].filter(Boolean),
  });
  modal.abrir();
}

function abrirNota(nota = null) {
  if (!nota && semBmAberto()) return;
  const x = nota || { bm: bmSugerido() };
  abrirFormulario({
    titulo: nota ? `NF ${nota.nf}` : 'Nova nota de faturamento direto',
    campos: [
      { nome: 'fornecedor', rotulo: 'Fornecedor', valor: x.fornecedor, obrigatorio: true, larguraTotal: true },
      { nome: 'nf', rotulo: 'Nota fiscal', valor: x.nf, obrigatorio: true },
      { nome: 'emissao', rotulo: 'Emissão', tipo: 'data', valor: x.emissao, obrigatorio: true },
      { nome: 'valor', rotulo: 'Valor total', tipo: 'moeda', valor: x.valor, obrigatorio: true, regras: { minimo: 0.01 } },
      { nome: 'bm', rotulo: 'Descontar no BM', tipo: 'select', valor: x.bm, obrigatorio: true, opcoes: opcoesBm() },
      { nome: 'descricao', rotulo: 'Item fornecido', valor: x.descricao, larguraTotal: true },
      { nome: 'capex', rotulo: 'CAPEX', tipo: 'select', valor: x.capex, placeholder: 'Selecione...', larguraTotal: true, obrigatorio: capex.length > 0, opcoes: capex.map((k) => ({ valor: k.codigo, texto: `${k.codigo} — ${k.nome}` })) },
    ],
    aoSalvar: (v, formulario) => {
      const repetida = notas.find((y) => y.id !== x.id && String(y.nf).trim() === String(v.nf).trim() && normalizarTexto(y.fornecedor) === normalizarTexto(v.fornecedor));
      if (repetida) { formulario.definirErro('nf', `NF já lançada para este fornecedor no ${rotuloBm(repetida.bm)}.`); return false; }
      /* o campo mostra 2 casas: sem alteracao, mantem o valor original da nota */
      const digitado = paraNumero(v.valor);
      const valor = nota && centavos(nota.valor) === centavos(digitado) ? nota.valor : digitado;
      // Mantem a grafia ja usada para o mesmo fornecedor (evita duplicar no filtro).
      const mesmoFornecedor = notas.find((y) => y.id !== x.id && normalizarTexto(y.fornecedor) === normalizarTexto(v.fornecedor));
      const novo = { id: x.id || novoId('nota'), capex: v.capex || '', descricao: v.descricao || '', bm: Number(v.bm), fornecedor: mesmoFornecedor ? mesmoFornecedor.fornecedor : String(v.fornecedor).trim(), nf: String(v.nf).trim(), emissao: v.emissao, valor };
      notas = nota ? notas.map((y) => (y.id === nota.id ? novo : y)) : [...notas, novo];
      return true;
    },
    aoExcluir: nota ? () => { notas = notas.filter((y) => y.id !== nota.id); } : null,
  });
}

function paginaFaturamentoDireto() {
  const q = quadroGerencial(bmAtual);
  let filtros = null;
  const tabela = criarTabela({
    dados: notas.map((x) => ({ ...x, bmTexto: rotuloBm(x.bm), capexNome: nomeCapex(x.capex), original: x })),
    porPagina: 50, listrada: true, ordenacao: { campo: 'emissao', direcao: 'desc' },
    camposBusca: ['nf', 'fornecedor', 'descricao', 'capexNome'],
    onLinhaClick: (l) => { if (podeLancar(l.bm)) abrirNota(l.original); else avisarSomenteConsulta(l.bm); },
    onAtualizar: ({ total, filtrados }) => filtros && filtros.definirMeta(`${filtrados} de ${total} notas`),
    vazio: { titulo: 'Nenhuma nota encontrada' },
    colunas: [
      { campo: 'nf', titulo: 'NF', fixa: true }, { campo: 'emissao', titulo: 'Emissão', tipo: 'data' }, { campo: 'fornecedor', titulo: 'Fornecedor' },
      { campo: 'descricao', titulo: 'Item' }, { campo: 'capexNome', titulo: 'CAPEX' }, { campo: 'bmTexto', titulo: 'BM' },
      { campo: 'valor', titulo: 'Valor', tipo: 'moeda', total: 'soma' },
    ],
  });
  filtros = criarBarraFiltros({
    busca: { placeholder: 'Pesquisar NF, fornecedor ou item...' },
    selects: [
      { campo: 'bmTexto', rotulo: 'BM', valor: notas.some((x) => x.bm === bmAtual) ? rotuloBm(bmAtual) : '', opcoes: medicoes.map((m) => rotuloBm(m.n)) },
      { campo: 'fornecedor', rotulo: 'Fornecedor', opcoes: [...new Set(notas.map((x) => x.fornecedor))].sort() },
    ],
    extras: [{ texto: 'Limpar', icone: 'fechar', variante: 'ghost', onClick: () => filtros.limpar() }],
    onMudar: (estado) => tabela.atualizarConsulta(estado),
  });
  tabela.atualizarConsulta(filtros.obterEstado());
  return [
    alertaFicticio(), faixaBm(),
    h('div', { class: 'ctc-grid ctc-grid--3' },
      criarKpi({ rotulo: `Descontado no ${rotuloBm(bmAtual)}`, valor: q.atual.fd, formato: 'moeda', icone: 'documento', solido: true }).elemento,
      criarKpi({ rotulo: 'Acumulado', valor: q.acumulado.fd, formato: 'moeda', icone: 'moeda', sub: contrato.fdPrevisto ? `${pct(q.acumulado.fd / contrato.fdPrevisto)} do previsto` : '' }).elemento,
      criarKpi({ rotulo: 'Saldo de faturamento direto', valor: contrato.fdPrevisto - q.acumulado.fd, formato: 'moeda', icone: 'caixa', sub: `Previsto: ${reais(contrato.fdPrevisto)}` }).elemento),
    filtros.elemento,
    criarPainel({ titulo: 'Notas de faturamento direto', icone: 'documento', semEspaco: true, conteudo: tabela.elemento }).elemento,
  ];
}

function abrirGlosa(glosa = null) {
  if (!glosa && semBmAberto()) return;
  const x = glosa || { bm: bmSugerido() };
  abrirFormulario({
    titulo: glosa ? 'Glosa técnica' : 'Nova glosa técnica',
    campos: [
      { nome: 'descricao', rotulo: 'Descrição', valor: x.descricao, obrigatorio: true, larguraTotal: true },
      { nome: 'bm', rotulo: 'BM', tipo: 'select', valor: x.bm, obrigatorio: true, opcoes: opcoesBm() },
      { nome: 'ponderacao', rotulo: 'Ponderação', valor: x.ponderacao },
      { nome: 'valor', rotulo: 'Valor glosado', tipo: 'moeda', valor: x.valor, obrigatorio: true, dica: 'Digite positivo: o app desconta do líquido.', regras: { minimo: 0.01 } },
      { nome: 'justificativa', rotulo: 'Detalhe / justificativa', tipo: 'textarea', valor: x.justificativa, larguraTotal: true },
    ],
    aoSalvar: (v) => {
      const novo = { id: x.id || novoId('glosa'), bm: Number(v.bm), descricao: v.descricao, ponderacao: v.ponderacao || '', valor: paraNumero(v.valor), justificativa: v.justificativa || '' };
      glosas = glosa ? glosas.map((y) => (y.id === glosa.id ? novo : y)) : [...glosas, novo];
      return true;
    },
    aoExcluir: glosa ? () => { glosas = glosas.filter((y) => y.id !== glosa.id); } : null,
  });
}

function paginaGlosas() {
  return [
    alertaFicticio(),
    criarPainel({
      titulo: 'Glosas técnicas', icone: 'alerta', semEspaco: true,
      conteudo: criarTabela({
        dados: glosas, listrada: true, ordenacao: { campo: 'bm', direcao: 'desc' },
        onLinhaClick: (l) => { if (podeLancar(l.bm)) abrirGlosa(l); else avisarSomenteConsulta(l.bm); },
        vazio: { titulo: 'Nenhuma glosa lançada', mensagem: 'O valor lançado aqui é descontado do líquido do BM.' },
        colunas: [
          { campo: 'bm', titulo: 'BM', formatar: (v) => rotuloBm(v) }, { campo: 'descricao', titulo: 'Descrição' }, { campo: 'ponderacao', titulo: 'Ponderação' },
          { campo: 'justificativa', titulo: 'Detalhe / justificativa' }, { campo: 'valor', titulo: 'Valor', tipo: 'moeda', total: 'soma' },
        ],
      }).elemento,
    }).elemento,
  ];
}


/* =============================================================================
   08. PAGINAS: RESUMO GERENCIAL, CAPEX, BOLETINS E CONTRATO
   ========================================================================== */

/** Tabela de duas colunas "dado | valor". */
function tabelaDados(linhas) {
  return criarTabela({
    altura: 'auto', compacta: true, cabecalhoClaro: true, dados: linhas.map(([rotulo, valor]) => ({ rotulo, valor })),
    colunas: [
      { campo: 'rotulo', titulo: 'Dado', ordenavel: false },
      { campo: 'valor', titulo: 'Valor', tipo: 'numero', ordenavel: false, formatar: (v) => (typeof v === 'number' ? reais(v) : (v || '—')) },
    ],
  }).elemento;
}

function paginaResumo() {
  const q = quadroGerencial(bmAtual);
  const a = q.atual;
  const t = contrato.taxas;
  const coluna = (campo, titulo) => ({ campo, titulo, tipo: 'moeda', ordenavel: false, formatar: (v) => reais(v), total: () => reais(q.acumulado[campo]) });
  const quadro = () => h('div', { class: 'ctc-stack' },
    criarPainel({
      titulo: `Quadro resumo gerencial — ${rotuloBm(bmAtual)} · ${periodoDe(bmAtual).texto}`, icone: 'relatorio', semEspaco: true,
      conteudo: criarTabela({
        dados: q.linhas, altura: 'auto', compacta: true, rotuloTotal: 'Acum.',
        linhaVariante: (l) => (l.n === bmAtual ? 'info' : null),
        colunas: [
          { campo: 'n', titulo: 'BM', fixa: true, ordenavel: false, formatar: (v) => (v ? rotuloBm(v) : 'Adiant.') },
          { campo: 'comp', titulo: 'Compet.', ordenavel: false, formatar: (v, l) => (l.n ? competencia(l.n) : '') },
          coluna('adiantamento', 'Adiantamento'), coluna('servicos', 'Medição'), coluna('aditivos', 'Aditivos'), coluna('reajuste', 'Reajuste'), coluna('fd', 'Fat. direto'),
          coluna('bruto', 'Valor bruto (NF)'), coluna('retencao', 'Retenção contratual'), coluna('desconto', 'Desc. adiantamento'), coluna('glosa', 'Glosa'), coluna('iss', 'ISS'), coluna('inss', 'INSS'), coluna('liquido', 'Valor líquido'),
        ],
      }).elemento,
    }).elemento,
    h('div', { class: 'ctc-grid ctc-grid--3' },
      criarPainel({ titulo: 'Faturamento', icone: 'documento', semEspaco: true, conteudo: tabelaDados([['Total faturado', q.acumulado.bruto], ['Faturado anterior', q.faturadoAnterior], ['Valor a faturar', a.bruto], ['Líquido liberado para pagamento', q.acumulado.liquido], ['Pago acumulado anterior', q.pagoAnterior], ['Valor atual a pagar', a.liquido]]) }).elemento,
      criarPainel({ titulo: 'Contrato', icone: 'moeda', semEspaco: true, conteudo: tabelaDados([['Valor contratual', q.valorTotal], ['Aditivos', q.acumulado.aditivos], ['Fat. direto previsto', contrato.fdPrevisto], ['Fat. empresa previsto', q.faturamentoEmpresa], ['Saldo contratual', q.saldoContratual], ['Saldo a pagar', q.faturamentoEmpresa - q.acumulado.liquido], ['Saldo de adiantamento', q.saldoAdiantamento]]) }).elemento,
      criarPainel({ titulo: 'Regras usadas', icone: 'configuracao', semEspaco: true, conteudo: tabelaDados([['Adiantamento', pct(t.adiantamento)], ['Desconto do adiantamento por BM', pct(t.descontoAdiantamento)], ['Retenção contratual', `${pct(t.retencao)} da NF`], ['ISS', `${pct(t.issAliquota)} sobre ${pct(t.issBase, 0)} da NF`], ['INSS', `${pct(t.inssAliquota)} sobre ${pct(t.inssBase, 0)} da NF`], ['Retenção prevista no contrato', q.retencaoPrevista]]) }).elemento),
    criarPainel({
      titulo: 'Assinaturas', icone: 'usuario',
      conteudo: h('div', { class: 'ctc-grid ctc-grid--auto' }, ASSINANTES.map(([k, texto]) => h('div', { class: 'ctc-text-center' },
        h('p', {}, '____________________________'), h('strong', {}, contrato.assinantes[k] || ' '), h('div', { class: 'ctc-text-muted ctc-text-sm' }, texto)))),
    }).elemento);
  const interno = () => criarPainel({
    titulo: `Resumo interno — ${rotuloBm(bmAtual)}`, icone: 'ficha', semEspaco: true,
    conteudo: tabelaDados([
      ['Competência', competencia(bmAtual)], ['Nº proposta (TAP)', contrato.tap], ['Centro de custos (CC)', contrato.centroCusto], ['Período do serviço', periodoDe(bmAtual).texto],
      ['Valor da medição', a.servicos + a.aditivos + a.reajuste], ['Faturamento direto', -a.fd], ['Valor da NF', a.bruto], ['Desconto do adiantamento', a.desconto],
      ['Retenções (contratual, ISS e INSS)', a.retencao + a.iss + a.inss], ['Glosa técnica', a.glosa], ['Valor líquido', a.liquido],
    ]),
  }).elemento;
  return [
    alertaFicticio(),
    faixaBm([
      criarBotao({ texto: 'Imprimir / PDF', icone: 'relatorio', variante: 'outline', onClick: () => window.print() }),
      criarBotao({ texto: 'Exportar Excel', icone: 'excel', onClick: () => exportarBoletim(bmAtual) }),
    ]),
    criarPainel({
      conteudo: h('div', { class: 'ctc-grid ctc-grid--4' }, [['Contratante', contrato.contratante], ['Contratada', contrato.contratada], ['Projeto', contrato.projeto], ['Pedido de compra', contrato.pedido]]
        .map(([r, v]) => h('div', {}, h('div', { class: 'ctc-text-muted ctc-text-xs' }, r), h('strong', {}, v || '—')))),
    }).elemento,
    criarAbas({ abas: [{ id: 'quadro', texto: 'Quadro gerencial', conteudo: quadro }, { id: 'interno', texto: 'Resumo interno', conteudo: interno }] }).elemento,
  ];
}

function paginaCapex() {
  const col = (campo, titulo) => ({ campo, titulo, tipo: 'moeda', total: 'soma', formatar: (v) => reais(v) });
  return [
    alertaFicticio(), faixaBm([criarBotao({ texto: 'Exportar Excel', icone: 'excel', onClick: () => exportarBoletim(bmAtual) })]),
    criarPainel({
      titulo: `Medição por CAPEX — ${rotuloBm(bmAtual)}`, icone: 'composicao', semEspaco: true,
      conteudo: criarTabela({
        dados: linhasCapex(bmAtual), altura: 'auto', compacta: true, listrada: true, vazio: { titulo: 'Nenhum CAPEX cadastrado' },
        colunas: [
          { campo: 'codigo', titulo: 'Código', fixa: true }, { campo: 'nome', titulo: 'CAPEX' },
          col('contratado', 'Contratado'), col('mes', 'Medido no mês'), col('fdMes', 'Fat. direto no mês'), col('nfMes', 'NF no mês'), col('acumulado', 'Medido acumulado'),
          { campo: 'avanco', titulo: '% total', tipo: 'numero', formatar: (v) => pct(v) }, col('saldo', 'Saldo'),
        ],
      }).elemento,
    }).elemento,
  ];
}

/* ---- Boletins: abrir, fechar, reabrir e ajustes ---- */

async function fecharBm(n) {
  const todas = conferencias(n);
  const erros = todas.filter((x) => x.tipo === 'danger');
  if (erros.length) {
    criarModal({
      titulo: `${rotuloBm(n)} ainda não pode ser fechado`, perigo: true, destruirAoFechar: true,
      conteudo: h('div', { class: 'ctc-stack' }, erros.map((x) => criarAlerta({ tipo: 'danger', titulo: x.titulo, mensagem: x.detalhe }))),
      acoes: [{ texto: 'Entendi', variante: 'primary' }],
    }).abrir();
    return;
  }
  const avisos = todas.filter((x) => x.tipo === 'warning').length;
  const r = resumoBm(n);
  if (!(await confirmar({
    titulo: `Fechar o ${rotuloBm(n)}?`,
    mensagem: `Medição ${reais(r.servicos)}, NF ${reais(r.bruto)}, líquido ${reais(r.liquido)}. ${avisos ? `Avisos nas conferências do Painel: ${avisos}. ` : ''}Depois de fechado, o BM fica só para consulta.`,
    textoConfirmar: 'Fechar BM',
  }))) return;
  medicaoDe(n).status = 'fechado';
  registrarAlteracao();
  toast.sucesso(`${rotuloBm(n)} fechado`, 'Salve a base para gravar.');
}

async function reabrirBm(n) {
  if (!(await confirmar({ titulo: `Reabrir o ${rotuloBm(n)}?`, mensagem: 'Mudanças neste BM alteram o acumulado anterior dos BMs seguintes.', textoConfirmar: 'Reabrir', perigo: true }))) return;
  medicaoDe(n).status = 'aberto';
  registrarAlteracao();
}

async function abrirProximoBm() {
  const ultimo = medicoes[medicoes.length - 1];
  if (ultimo.status !== 'fechado') { toast.aviso(`Feche o ${rotuloBm(ultimo.n)} primeiro`, 'O próximo BM começa depois que o atual é fechado.'); return; }
  const n = ultimo.n + 1;
  if (!(await confirmar({ titulo: `Abrir o ${rotuloBm(n)}?`, mensagem: `Período: ${periodoDe(n).texto}. O acumulado dos BMs anteriores entra sozinho.`, textoConfirmar: 'Abrir BM' }))) return;
  medicoes = [...medicoes, { n, status: 'aberto', q: {} }];
  bmAtual = n;
  registrarAlteracao();
}

function abrirAjustesBm(n) {
  const m = medicaoDe(n);
  abrirFormulario({
    titulo: `Ajustes do ${rotuloBm(n)}`,
    campos: [
      { nome: 'aditivos', rotulo: 'Aditivos medidos no mês', tipo: 'moeda', valor: num(m.aditivos) },
      { nome: 'reajuste', rotulo: 'Reajuste', tipo: 'moeda', valor: num(m.reajuste) },
      { nome: 'desconto', rotulo: 'Desconto do adiantamento informado', tipo: 'moeda', valor: m.descontoInformado ?? '', larguraTotal: true, dica: `Deixe vazio para usar a regra do contrato (${reais(resumoBm(n).descontoCalculado)}).` },
    ],
    aoSalvar: (v) => {
      m.aditivos = num(paraNumero(v.aditivos));
      m.reajuste = num(paraNumero(v.reajuste));
      const d = paraNumero(v.desconto);
      if (d == null) delete m.descontoInformado; else m.descontoInformado = d;
      return true;
    },
  });
}

function paginaBoletins(app) {
  const acao = (texto, onClick, variante = 'outline') => criarBotao({ texto, tamanho: 'sm', variante, apenasEdicao: true, onClick });
  return [
    alertaFicticio(),
    criarPainel({
      titulo: 'Boletins de medição', icone: 'calendario', semEspaco: true,
      conteudo: criarTabela({
        dados: medicoes.map((m) => ({ ...resumoBm(m.n), status: m.status, periodo: periodoDe(m.n).texto })),
        altura: 'auto', ordenacao: { campo: 'n', direcao: 'desc' },
        colunas: [
          { campo: 'n', titulo: 'BM', formatar: (v) => rotuloBm(v) }, { campo: 'periodo', titulo: 'Período', ordenavel: false },
          { campo: 'status', titulo: 'Situação', render: (v) => criarBadge({ texto: v === 'fechado' ? 'Fechado' : 'Em aberto', variante: v === 'fechado' ? 'success' : 'warning' }) },
          { campo: 'servicos', titulo: 'Medição', tipo: 'moeda', total: 'soma' }, { campo: 'bruto', titulo: 'NF', tipo: 'moeda', total: 'soma' }, { campo: 'liquido', titulo: 'Líquido', tipo: 'moeda', total: 'soma' },
          {
            campo: 'acoes', titulo: 'Ações', ordenavel: false,
            render: (v, l) => h('div', { class: 'ctc-cluster' },
              criarBotao({ texto: 'Ver', tamanho: 'sm', variante: 'ghost', onClick: () => { bmAtual = l.n; app.navegar('boletim'); } }),
              l.status === 'fechado' ? acao('Reabrir', () => reabrirBm(l.n)) : [acao('Ajustes', () => abrirAjustesBm(l.n)), acao('Fechar BM', () => fecharBm(l.n), 'primary')]),
          },
        ],
      }).elemento,
    }).elemento,
  ];
}

function paginaContrato() {
  const t = contrato.taxas;
  const campoTexto = (nome, rotulo, extra = {}) => ({ nome, rotulo, valor: contrato[nome], ...extra });
  const campoTaxa = (nome, rotulo) => ({ nome, rotulo, tipo: 'percentual', valor: t[nome] * 100, obrigatorio: true, regras: { minimo: 0, maximo: 100 } });
  const campos = [
    campoTexto('contratante', 'Contratante'), campoTexto('contratada', 'Contratada'), campoTexto('cnpj', 'CNPJ da contratada'),
    campoTexto('projeto', 'Projeto'), campoTexto('pedido', 'Pedido de compra'), campoTexto('dataInicial', 'Data inicial do contrato (O.S.)', { tipo: 'data' }),
    campoTexto('tap', 'Nº proposta (TAP)'), campoTexto('centroCusto', 'Centro de custos (CC)'), campoTexto('primeiraCompetencia', 'Mês do BM 01', { tipo: 'mes', obrigatorio: true }),
    campoTexto('valorContratual', 'Valor contratual', { tipo: 'moeda', obrigatorio: true }), campoTexto('fdPrevisto', 'Faturamento direto previsto', { tipo: 'moeda' }),
    campoTaxa('adiantamento', 'Adiantamento sobre o contrato'), campoTaxa('descontoAdiantamento', 'Desconto do adiantamento por BM'), campoTaxa('retencao', 'Retenção contratual (sobre a NF)'),
    campoTaxa('issBase', 'ISS: base de cálculo'), campoTaxa('issAliquota', 'ISS: alíquota'), campoTaxa('inssBase', 'INSS: base de cálculo'), campoTaxa('inssAliquota', 'INSS: alíquota'),
    ...ASSINANTES.map(([k, texto]) => ({ nome: `ass_${k}`, rotulo: `Assina: ${texto}`, valor: contrato.assinantes[k] || '' })),
  ].map((x) => ({ ...x, desabilitado: !sessao.podeEditar() }));
  const formulario = criarFormulario({
    campos, colunas: 3, textoEnviar: 'Salvar contrato',
    onEnviar: async (v) => {
      const taxas = Object.fromEntries(Object.keys(TAXAS_PADRAO).map((k) => [k, Math.round(num(paraNumero(v[k])) * 1e6) / 1e8]));
      const mudouRegra = Object.keys(taxas).some((k) => Math.abs(taxas[k] - t[k]) > 1e-9) || v.primeiraCompetencia !== contrato.primeiraCompetencia;
      if (mudouRegra && medicoes.some((m) => m.status === 'fechado') && !(await confirmar({
        titulo: 'Recalcular BMs fechados?', mensagem: 'Os percentuais e o mês do BM 01 valem para todos os boletins, inclusive os fechados.', textoConfirmar: 'Alterar mesmo assim', perigo: true,
      }))) return;
      const textos = Object.fromEntries(['contratante', 'contratada', 'projeto', 'cnpj', 'pedido', 'tap', 'centroCusto'].map((k) => [k, String(v[k] || '').trim()]));
      contrato = {
        ...contrato, ...textos, taxas, dataInicial: v.dataInicial || '', primeiraCompetencia: v.primeiraCompetencia,
        valorContratual: num(paraNumero(v.valorContratual)), fdPrevisto: num(paraNumero(v.fdPrevisto)),
        assinantes: Object.fromEntries(ASSINANTES.map(([k]) => [k, String(v[`ass_${k}`] || '').trim()])),
      };
      registrarAlteracao();
      toast.sucesso('Contrato atualizado', 'Salve a base para gravar.');
    },
  });
  return [alertaFicticio(), criarPainel({ titulo: 'Dados do contrato, percentuais e assinantes', icone: 'configuracao', conteudo: formulario.elemento }).elemento];
}


/* =============================================================================
   09. MONTAGEM DO APLICATIVO
   ========================================================================== */

const MARCA = { logo: 'CTC', titulo: 'Medição do Cliente' };

function abrirAjuda() {
  criarModal({
    titulo: 'Sobre a Medição do Cliente', destruirAoFechar: true,
    conteudo: h('div', { class: 'ctc-stack' },
      h('p', {}, 'Boletim de medição enviado ao cliente: planilha contratual, medição do mês, faturamento direto, retenções e valor líquido.'),
      criarAlerta({ tipo: 'info', titulo: 'Valor da NF', mensagem: 'Medição + aditivos + reajuste − faturamento direto.' }),
      criarAlerta({ tipo: 'info', titulo: 'Valor líquido', mensagem: 'NF − retenção contratual − desconto do adiantamento − glosa − ISS − INSS. Os percentuais ficam em Contrato.' }),
      criarAlerta({ tipo: 'info', titulo: 'Avanço do P6', mensagem: 'Quantidade do mês = avanço acumulado do cronograma − medido nos BMs anteriores. Se o cronograma estiver abaixo do já medido, o medido é mantido.' }),
      criarAlerta({ tipo: 'warning', titulo: 'Como salvar', mensagem: 'As alterações ficam só nesta tela até usar Controlador > Ferramentas > Salvar na nuvem ou Exportar JSON.' })),
    acoes: [{ texto: 'Fechar', variante: 'primary' }],
  }).abrir();
}

function abrirTutorial() {
  const passos = [
    ['Importar', 'Na tela de entrada, abra a versão na nuvem ou o arquivo JSON da obra.'],
    ['Boletins', 'Abra o próximo BM. O acumulado anterior vem sozinho.'],
    ['Lançar medição', 'Importe o avanço do P6 e confira o que muda, ou digite o % no mês ou o % acumulado de cada item.'],
    ['Faturamento direto', 'Lance as notas que serão descontadas no BM.'],
    ['Painel', 'Veja as conferências: o que estiver em vermelho impede o fechamento.'],
    ['Resumo gerencial', 'Confira NF, retenções e líquido; imprima em PDF (paisagem) ou exporte para Excel.'],
    ['Fechar BM', 'Em Boletins, feche o BM. Ele fica só para consulta.'],
    ['Salvar', 'Use Controlador > Ferramentas > Salvar na nuvem.'],
  ];
  criarModal({
    titulo: 'Tutorial (passo a passo)', destruirAoFechar: true,
    conteudo: h('ol', { class: 'ctc-stack' }, passos.map(([t, texto]) => h('li', {}, h('strong', {}, `${t}: `), texto))),
    acoes: [{ texto: 'Fechar', variante: 'primary' }],
  }).abrir();
}

function abrirAplicativo({ perfil, usuario, base, nomeArquivo }) {
  aplicativoAberto = true;
  baseDemonstrativa = !nomeArquivo && Boolean(base && base.dados && emLista(base.dados.notas).some((x) => String(x.id).startsWith('nota-demo-')));
  identidade = { ...IDENTIDADE_PADRAO, ...(base.identidade || {}) };
  sessao.iniciar({ perfil, usuario, base, nomeArquivo });
  carregarDados(base);
  const leitor = perfil === 'visualizador';
  const subtituloCabecalho = () => identidade.subtitulo || '';
  const desligarProtecao = protegerSaida(sessao);

  /* Volta a tela inicial SEM retirar a base. */
  const sairApp = () => {
    desligarProtecao();
    const estado = sessao.obter();
    if (!estado.alteracoes) {
      telaEntrada.definirBase({ ...obterBaseParaSalvar(), salvoEm: estado.ultimoSalvamento || estado.base.salvoEm || null }, estado.nomeArquivo);
    }
    app.destruir();
    appAtual = null;
    aplicativoAberto = false;
    telaEntrada.mostrar();
  };

  const sairDoMenu = async () => {
    if (sessao.obter().alteracoes && !(await confirmar({
      titulo: 'Sair sem salvar?',
      mensagem: 'Há alterações que ainda não foram salvas. Se sair agora, elas serão perdidas.',
      textoConfirmar: 'Sair sem salvar',
      perigo: true,
    }))) return;
    sairApp();
  };

  const botaoControlador = criarBotaoSessao({
    sessao,
    texto: 'Controlador',
    onClick: () => abrirPainelControlador({
      sessao,
      titulo: `Controlador — ${usuario ? usuario.nome : NOME_PERFIL[perfil]}`,
      prefixoArquivo: FORMATO_BASE,
      obterBaseParaSalvar,
      armazenamento,
      administrador: ADMINISTRADOR,
      portal: acessoPortal,
      onEditarCabecalho: () => abrirEditorCabecalho({
        identidade,
        onSalvar: (nova) => {
          identidade = { ...identidade, ...nova };
          app.cabecalho.definirTitulo(identidade.titulo);
          app.cabecalho.definirSubtitulo(subtituloCabecalho());
          app.cabecalho.definirLogo(identidade.logo || MARCA.logo);
          sessao.marcarAlteracao();
          toast.sucesso('Cabeçalho atualizado', 'Salve a base para gravar a alteração.');
        },
      }),
      onSair: sairApp,
    }),
  });

  const app = montarAplicativo({
    marca: { logo: identidade.logo || MARCA.logo, titulo: identidade.titulo, subtitulo: baseDemonstrativa ? 'Dados fictícios' : 'Boletim de medição da obra' },
    cabecalho: {
      titulo: identidade.titulo,
      subtitulo: subtituloCabecalho(),
      acoes: [
        { texto: 'Ajuda', icone: 'info', variante: 'outline', onClick: abrirAjuda },
        botaoControlador,
      ],
    },
    menu: {
      secoes: [
        {
          titulo: 'Medição',
          itens: [
            { id: 'painel', texto: 'Painel', icone: 'barras' },
            { id: 'lancar', texto: 'Lançar medição', icone: 'editar' },
            { id: 'boletim', texto: 'Boletim (planilha)', icone: 'tabela' },
            { id: 'fd', texto: 'Faturamento direto', icone: 'documento' },
            { id: 'glosas', texto: 'Glosa técnica', icone: 'alerta' },
          ],
        },
        {
          titulo: 'Fechamento',
          itens: [
            { id: 'resumo', texto: 'Resumo gerencial', icone: 'relatorio' },
            { id: 'capex', texto: 'Medição por CAPEX', icone: 'composicao' },
            { id: 'boletins', texto: 'Boletins', icone: 'calendario' },
            { id: 'contrato', texto: 'Contrato', icone: 'configuracao' },
          ],
        },
      ],
      rodape: 'Medição do Cliente v1.0 · CTC App Standard v1.11',
    },
    paginas: {
      painel: { titulo: 'Painel', caminho: ['Medição'], render: paginaPainel },
      lancar: { titulo: 'Lançar medição', caminho: ['Medição'], render: paginaLancar },
      boletim: { titulo: 'Boletim de medição', caminho: ['Medição'], render: paginaBoletim },
      fd: {
        titulo: 'Faturamento direto', caminho: ['Medição'], render: paginaFaturamentoDireto,
        acoes: [{ texto: 'Nova nota', icone: 'mais', variante: 'primary', apenasEdicao: true, onClick: () => abrirNota() }],
      },
      glosas: {
        titulo: 'Glosa técnica', caminho: ['Medição'], render: paginaGlosas,
        acoes: [{ texto: 'Nova glosa', icone: 'mais', variante: 'primary', apenasEdicao: true, onClick: () => abrirGlosa() }],
      },
      resumo: { titulo: 'Resumo gerencial', caminho: ['Fechamento'], render: paginaResumo },
      capex: { titulo: 'Medição por CAPEX', caminho: ['Fechamento'], render: paginaCapex },
      boletins: {
        titulo: 'Boletins', caminho: ['Fechamento'], render: paginaBoletins,
        acoes: [{ texto: 'Abrir próximo BM', icone: 'mais', variante: 'primary', apenasEdicao: true, onClick: () => abrirProximoBm() }],
      },
      contrato: { titulo: 'Contrato', caminho: ['Fechamento'], render: paginaContrato },
    },
    paginaInicial: 'painel',
    somenteLeitura: leitor,
    onSair: sairDoMenu,
  });
  appAtual = app;

  mostrarBoasVindas({
    nome: usuario ? usuario.nome : '',
    perfil: NOME_PERFIL[perfil] || perfil,
    visualizador: perfil === 'visualizador',
    aplicativo: identidade.titulo,
    local: identidade.subtitulo,
    logo: identidade.logo,
  });

  /* Exposto apenas para inspecao no console do navegador durante testes */
  window.ctcAppBase = { app, sessao };
}


/* =============================================================================
   10. ABERTURA: PORTAL KZ -> TELA DE ENTRADA -> (Entrar) PRIVACIDADE E TERMOS
   Fluxo de abertura do Grupo CSD (padrao v1.9.0). Nao remova nem mude a ordem.
   ========================================================================== */

let telaEntrada = null;
let acessoPortal = null;      // { nome, email, papel: 'leitor'|'editor'|'admin', obra }
let aplicativoAberto = false;
let telaPortal = null;

function trocarTelaPortal(nova) {
  if (telaPortal) telaPortal.remover();
  telaPortal = nova;
}

async function sairDoPortal() {
  try { await sair(); } catch (erro) { toast.erro('Não foi possível sair', erro.message); }
}

function mostrarAviso(aviso, mensagem, acoes = []) {
  trocarTelaPortal(criarTelaAviso({
    logo: MARCA.logo, titulo: MARCA.titulo, aviso, mensagem, acoes,
    onSair: PORTAL_KZ.exigir ? sairDoPortal : () => window.location.reload(),
  }));
}

/** 3. Tela de entrada: perfis liberados pelo papel no Portal, sem senha local. */
function mostrarEntrada() {
  prepararEntrada();
  telaEntrada.mostrar();
}

/** Cria a tela de entrada sem mostrar (o app volta para ela em "Trocar perfil / Sair"). */
function prepararEntrada() {
  trocarTelaPortal(null);
  if (!telaEntrada) {
    telaEntrada = criarTelaEntrada({
      logo: MARCA.logo,
      titulo: MARCA.titulo,
      subtitulo: 'Escolha como deseja acessar este arquivo',
      formato: FORMATO_BASE,
      prefixoArquivo: FORMATO_BASE,
      administrador: ADMINISTRADOR,
      baseInicial: criarBaseDemonstrativa(),
      armazenamento,
      criarBaseNova: () => ({ ...criarBaseVazia(FORMATO_BASE), identidade: { ...IDENTIDADE_PADRAO }, dados: dadosEmBranco() }),
      textoBaseInicial: 'Nenhuma base importada: será usada a base de demonstração com dados fictícios.',
      rodape: 'Medição do Cliente v1.0 · CTC App Standard v1.11 — acesso pelo login do Portal KZ.',
      portal: acessoPortal,
      onSairPortal: PORTAL_KZ.exigir ? sairDoPortal : undefined,
      privacidade: PRIVACIDADE,
      etapasCarregamento: ETAPAS_CARREGAMENTO_APP,
      onAjuda: abrirAjuda,
      onTutorial: abrirTutorial,
      onEntrar: entrarComAceite,
    });
  } else {
    telaEntrada.definirPortal(acessoPortal);
  }
}

/* Base unica do controle: quem entra pelo Portal vai direto para a versao salva mais recente,
   com o maior perfil liberado pelo papel (admin -> Administrador, editor -> Controlador,
   leitor -> Visualizador). Sem versao salva, ou se a abertura falhar, segue a tela de entrada. */
const PERFIL_DO_PAPEL = { admin: 'administrador', editor: 'controlador', leitor: 'visualizador' };

async function abrirBaseDaNuvem() {
  const perfil = PERFIL_DO_PAPEL[acessoPortal.papel];
  let versoes = [];
  try { versoes = await armazenamento.listar(); } catch (erro) { toast.erro('Não foi possível ler a nuvem', erro.message); }
  if (!perfil || !versoes.length) { mostrarEntrada(); return; }
  const versao = versoes[0];
  prepararEntrada();
  exigirAceitePrivacidade({
    ...PRIVACIDADE,
    onCancelar: () => { telaEntrada.mostrar(); toast.aviso('Aceite necessário', 'Para entrar é preciso ler e aceitar o Aviso de Privacidade e os Termos de Uso.'); },
  }, async () => {
    const car = mostrarCarregamento('nuvem', versao.nome, { logo: MARCA.logo, etapas: ETAPAS_CARREGAMENTO_APP.nuvem });
    try {
      const registro = await armazenamento.abrir(versao.id);
      const resultado = validarBase(registro.base, { formato: FORMATO_BASE });
      if (!resultado.valida) throw new Error(resultado.erros.join(' '));
      const nomeArquivo = `Nuvem: ${registro.nome}`;
      telaEntrada.definirBase(resultado.base, nomeArquivo);
      await car.fim(true);
      abrirAplicativo({ perfil, usuario: { login: acessoPortal.email, nome: acessoPortal.nome || acessoPortal.email }, base: JSON.parse(JSON.stringify(resultado.base)), nomeArquivo });
    } catch (erro) {
      await car.fim(false, 'Base não aberta');
      toast.erro('Base não aberta', erro.message);
      telaEntrada.mostrar();
    }
  });
}

/** 2. Aviso de Privacidade e Termos de Uso: aparece ao clicar em Entrar (uma vez por abertura do controle). */
function entrarComAceite(entrada) {
  exigirAceitePrivacidade({
    ...PRIVACIDADE,
    onCancelar: () => { if (telaEntrada) telaEntrada.mostrar(); toast.aviso('Aceite necessário', 'Para entrar é preciso ler e aceitar o Aviso de Privacidade e os Termos de Uso.'); },
  }, () => abrirAplicativo(entrada));
}

/** Codigo do controle na obra: o cadastrado no Portal cujo link contem PORTAL_KZ.link. */
async function acessoNoControle(obra) {
  let acesso = await papelNaObra(obra, PORTAL_KZ.controle);
  if (!acesso.obra) return { ...acesso, controle: PORTAL_KZ.controle };
  const controles = acesso.obra.controles || {};
  const id = Object.keys(controles).find((k) => String((controles[k] || {}).url || '').toLowerCase().includes(PORTAL_KZ.link)) || PORTAL_KZ.controle;
  if (id !== PORTAL_KZ.controle) acesso = await papelNaObra(obra, id);
  return { ...acesso, controle: id };
}

/** 1. Confere no Portal a obra e o papel de quem entrou. Devolve o acesso ou null (com a tela de aviso). */
async function conferirAcessoPortal(usuario) {
  let obra = obraDaUrl();
  if (!obra) {
    const obras = await obrasComAcesso(PORTAL_KZ.controle);
    if (!obras.length) {
      mostrarAviso('Sem acesso', `Seu login (${usuario.email}) não tem acesso ao ${PORTAL_KZ.nome} em nenhuma obra. Peça ao gestor da obra para liberar no Portal KZ.`);
      return null;
    }
    if (obras.length === 1) obra = obras[0].id;
    else {
      obra = await new Promise((resolver) => {
        trocarTelaPortal(criarTelaEscolhaObra({
          logo: MARCA.logo, titulo: MARCA.titulo, obras,
          onEscolher: (o) => resolver(o.id),
          onSair: () => { resolver(null); sairDoPortal(); },
        }));
      });
      if (!obra) return null;
    }
  }
  const acesso = await acessoNoControle(obra);
  if (!acesso.obra) {
    mostrarAviso('Obra não encontrada', `A obra "${obra}" não existe no Portal KZ. Confira o link recebido.`);
    return null;
  }
  if (!acesso.papel) {
    mostrarAviso('Sem acesso', `Seu login (${usuario.email}) não tem acesso ao ${PORTAL_KZ.nome} na obra ${acesso.obra.sigla || obra}. Peça ao gestor da obra para liberar no Portal KZ.`);
    return null;
  }
  try { localStorage.setItem('kz-portal-obra', obra); } catch (erro) { /* sem armazenamento local */ }
  armazenamento = criarArmazenamentoObra({ obra, controle: acesso.controle });
  return { nome: acesso.nome, email: usuario.email, papel: acesso.papel, obra: acesso.obra.sigla || obra };
}

/* Inicio: Portal KZ -> tela de entrada -> (Entrar) Privacidade e Termos -> aplicativo */
function iniciar() {
  if (!PORTAL_KZ.exigir) { mostrarEntrada(); return; }
  iniciarFirebase(PORTAL_KZ.firebase);
  observarLogin(async (usuario) => {
    if (aplicativoAberto) return;
    if (!usuario) {
      acessoPortal = null;
      if (telaEntrada) { telaEntrada.remover(); telaEntrada = null; }
      const telaLogin = criarTelaLogin({
        logo: MARCA.logo,
        titulo: MARCA.titulo,
        subtitulo: 'Entre com o e-mail e a senha do Portal KZ',
        rodape: 'O acesso a este controle é liberado pelo gestor da obra no Portal KZ.',
        permitirCriarConta: false,
      });
      trocarTelaPortal(telaLogin);
      telaLogin.mostrar();
      return;
    }
    try {
      const acesso = await conferirAcessoPortal(usuario);
      if (!acesso) return;
      acessoPortal = acesso;
      await abrirBaseDaNuvem();
    } catch (erro) {
      mostrarAviso('Não foi possível conferir o acesso', erro.message,
        [criarBotao({ texto: 'Tentar de novo', icone: 'sinc', variante: 'primary', bloco: true, onClick: () => window.location.reload() })]);
    }
  }).catch((erro) => {
    mostrarAviso('Não foi possível conectar ao Portal KZ', erro.message,
      [criarBotao({ texto: 'Tentar de novo', icone: 'sinc', variante: 'primary', bloco: true, onClick: () => window.location.reload() })]);
  });
}
iniciar();
