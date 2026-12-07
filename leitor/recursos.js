'use strict';
/* Mr. B Reader — recursos de leitura e de biblioteca (2.3)
   Busca no texto, links e prévias do PDF, voltar, exibição do PDF, ficha e citação, exportações,
   filtros e etiquetas, todas as anotações, marcadores, dicionário/tradução, voz, layout do texto,
   estatísticas, backup e atualização automática (Windows).
   Usa as variáveis e funções do app.js (carregado antes). */

/* ================= utilidades ================= */
const BLOCOS = 'p,div,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,dd,dt,section,article,aside,figcaption,pre,header,footer,nav,tr,table,ul,ol,dl,figure,body';
/* texto normalizado (sem acento, minúsculo, espaços simples) com o mapa de volta para o texto original */
function normMapa(t) {
  let n = '', esp = true;
  const m = [];
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '­') continue;                         // hífen invisível
    if (/\s/.test(c)) { if (!esp) { n += ' '; m.push(i); esp = true; } continue; }
    esp = false;
    const d = c.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    for (let k = 0; k < d.length; k++) { n += d[k]; m.push(i); }
  }
  return { n, m };
}
const normTermo = q => normMapa(String(q || '').trim()).n.trim();
function ocorrencias(n, q, max = 5000) {
  const r = [];
  if (!q) return r;
  let i = n.indexOf(q);
  while (i >= 0 && r.length < max) { r.push(i); i = n.indexOf(q, i + q.length); }
  return r;
}
/* junta os textos de um elemento; quebra de bloco ou <br> vira espaço */
function textoComNos(raiz, separarBlocos) {
  const nos = []; let txt = '';
  const doc = raiz.ownerDocument;
  const w = doc.createTreeWalker(raiz, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let ultimoBloco = null;
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 1) { if (n.tagName.toLowerCase() === 'br') txt += ' '; continue; }
    if (!n.data) continue;
    const pai = n.parentElement && n.parentElement.tagName.toLowerCase();
    if (pai === 'script' || pai === 'style' || pai === 'title') continue;
    if (separarBlocos) {
      const b = n.parentElement && n.parentElement.closest(BLOCOS);
      if (ultimoBloco && b !== ultimoBloco) txt += ' ';
      ultimoBloco = b;
    }
    nos.push({ no: n, ini: txt.length });
    txt += n.data;
  }
  return { txt, nos };
}
/* posição no texto juntado → nó de texto e deslocamento */
function pontoNoTexto(nos, pos, fim) {
  let lo = 0, hi = nos.length - 1, k = 0;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (nos[mid].ini <= pos) { k = mid; lo = mid + 1; } else hi = mid - 1; }
  const x = nos[k], len = x.no.data.length;
  let off = pos - x.ini;
  if (off >= len) {                                         // caiu num espaço entre blocos
    if (fim) return [x.no, len];
    const nx = nos[k + 1]; return nx ? [nx.no, 0] : [x.no, len];
  }
  return [x.no, fim ? off + 1 : off];
}
function faixaNoTexto(doc, nos, a, b) {   // [a, b) no texto original
  if (!nos.length || b <= a) return null;
  const [n1, o1] = pontoNoTexto(nos, a, false), [n2, o2] = pontoNoTexto(nos, b - 1, true);
  const r = doc.createRange();
  try { r.setStart(n1, o1); r.setEnd(n2, o2); } catch (e) { return null; }
  return r;
}
function trechoEm(txt, ini, fim, folga = 50) {
  const a = Math.max(0, ini - folga), b = Math.min(txt.length, fim + folga);
  return { antes: (a > 0 ? '…' : '') + txt.slice(a, ini).replace(/\s+/g, ' ').trimStart(), achado: txt.slice(ini, fim), depois: txt.slice(fim, b).replace(/\s+/g, ' ').trimEnd() + (b < txt.length ? '…' : '') };
}
function abrirExterno(url) {
  try { const u = new URL(url); if (!/^(https?|mailto):$/.test(u.protocol)) return; window.open(u.toString(), '_blank', 'noopener,noreferrer'); } catch (e) {}
}
function hojeISO(d = new Date()) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function duracao(seg, curto) {
  seg = Math.max(0, Math.round(seg));
  if (seg < 60) return curto ? 'menos de 1 min' : seg + ' s';
  const min = Math.round(seg / 60);
  if (min < 60) return min + ' min';
  const h = Math.floor(min / 60), m = min % 60;
  return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') + ' min' : '');
}
const esperaMs = ms => new Promise(r => setTimeout(r, ms));
function aparelhoId() {
  if (!/^[a-z0-9]{6,24}$/.test(dados.prefs.aparelho || '')) { dados.prefs.aparelho = (Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-z0-9]/g, '').slice(0, 14); gravar(); }
  return dados.prefs.aparelho;
}

/* ================= abrir / fechar um livro ================= */
let irDepoisDeAbrir = null;   // { marca } ou { marcador }: usado por "todas as anotações"
function aoAbrirLivro() {
  document.body.classList.toggle('lendo-pdf', !!pdf);
  document.body.classList.toggle('lendo-epub', !!epub);
  historicoLinks.length = 0; atualizarVoltar();
  atualizarListaMarcadores(); atualizarBotaoMarcador();
  est.iniciar();
  fichaAutomatica().catch(e => console.warn('ficha', e));
  if (pdf) capitulosPDF();
  if (irDepoisDeAbrir && reg) { const alvo = irDepoisDeAbrir; irDepoisDeAbrir = null; if (alvo.marca) irParaMarca(alvo.marca); }
}
function irParaMarca(id) {
  const m = reg && reg.marcas.find(x => x.id === id);
  if (!m) return;
  if (m.pagina) setTimeout(() => { if (pdf) irPaginaPDF(m.pagina, true, m.rects[0] ? m.rects[0][1] : undefined); }, 120);   // depois de o PDF terminar de montar
  else if (epub) epub.rend.display(m.cfi).then(() => redesenharMarcasLogo());
  setTimeout(() => { const r = $('#area').getBoundingClientRect(); abrirPop(m, r.left + r.width / 2, r.top + 80); }, 500);
}
function aoFecharLivro() {
  voz.parar();
  fecharBusca(true);
  est.parar();
  esconderPrevia();
  popLayout(false);
  historicoLinks.length = 0; atualizarVoltar();
  $('#rod-resta').hidden = true;
  popSumario(false); sumarioDefinir([], null);
  document.body.classList.remove('lendo-pdf', 'lendo-epub');
}
function aoMudarPosicao(pag, loc) {
  atualizarBotaoMarcador();
  atualizarCapitulo(pag, loc);
  if (lado.aberto) acompanharLado(false);
  if (pag) est.pagina(pag);
  tempoRestante(pag, loc);
}

/* ================= busca no texto (Ctrl+F) ================= */
const busca = { termo: '', res: [], i: -1, rodada: 0, procurando: false, anotacao: null, textosPDF: new Map() };
function abrirBusca(termo) {
  if (!atual) return;
  const b = $('#busca'); b.hidden = false; $('#bt-busca').classList.add('ativo');
  const inp = $('#busca-txt');
  if (typeof termo === 'string' && termo) { inp.value = termo; buscar(termo); }
  inp.focus(); inp.select();
}
function fecharBusca(silencioso) {
  busca.rodada++; busca.termo = ''; busca.res = []; busca.i = -1; busca.procurando = false;
  $('#busca').hidden = true; $('#busca-lista').hidden = true; $('#busca-lista-bt').setAttribute('aria-expanded', 'false');
  $('#bt-busca').classList.remove('ativo');
  $('#busca-qtd').textContent = '';
  document.querySelectorAll('.camada-busca').forEach(c => c.replaceChildren());
  tirarAnotacaoBusca();
  if (!silencioso && document.activeElement === $('#busca-txt')) $('#busca-txt').blur();
}
function tirarAnotacaoBusca() {
  if (busca.anotacao && epub) { try { epub.rend.annotations.remove(busca.anotacao, 'underline'); } catch (e) {} }
  busca.anotacao = null;
}
function mostrarQtdBusca() {
  const q = $('#busca-qtd'), n = busca.res.length;
  if (!busca.termo) { q.textContent = ''; return; }
  if (!n) q.textContent = busca.procurando ? 'procurando…' : 'nada encontrado';
  else q.textContent = (busca.i >= 0 ? (busca.i + 1) + ' de ' : '') + n + (n >= 2000 ? '+' : '') + (busca.procurando ? '…' : '');
  q.classList.toggle('nada', !n && !busca.procurando);
}
async function textoPaginaPDF(i) {
  if (busca.textosPDF.has(i)) return busca.textosPDF.get(i);
  const pg = await pdf.doc.getPage(i);
  const tc = await pg.getTextContent();
  const t = tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('');
  if (busca.textosPDF.size > 3000) busca.textosPDF.clear();
  busca.textosPDF.set(i, t);
  return t;
}
async function buscar(termo) {
  const rodada = ++busca.rodada;
  const q = normTermo(termo);
  busca.termo = q; busca.res = []; busca.i = -1;
  document.querySelectorAll('.camada-busca').forEach(c => c.replaceChildren());
  tirarAnotacaoBusca();
  $('#busca-lista').replaceChildren();
  if (q.length < 2) { busca.procurando = false; mostrarQtdBusca(); return; }
  busca.procurando = true; mostrarQtdBusca();
  const vivo = () => rodada === busca.rodada && atual;
  const add = r => {
    if (busca.res.length >= 2000) return false;
    busca.res.push(r);
    if (busca.res.length <= 400) itemListaBusca(r, busca.res.length - 1);
    return true;
  };
  let primeiro = true;
  const irPrimeiro = () => {
    if (!primeiro || !busca.res.length) return;
    primeiro = false;
    // primeiro resultado depois da posição atual
    let k = 0;
    if (pdf) { const p = paginaAtualPDF(); k = Math.max(0, busca.res.findIndex(r => r.pagina >= p)); }
    irResultado(k);
  };
  try {
    if (pdf) {
      const n = pdf.doc.numPages, docAtual = pdf.doc;
      const inicio = Math.max(1, (reg && reg.pos.pagina) || 1);
      // procura primeiro da página atual até o fim; depois o começo (a lista fica em ordem de página)
      const ordem = [];
      for (let i = 1; i <= n; i++) ordem.push(i);
      let achadosAntes = 0;
      for (let k = 0; k < ordem.length; k++) {
        if (!vivo() || pdf.doc !== docAtual) return;
        const i = ordem[k];
        const t = await textoPaginaPDF(i);
        const { n: tn, m } = normMapa(t);
        let j = 0;
        for (const pos of ocorrencias(tn, q)) {
          const a = m[pos], b = m[pos + q.length - 1] + 1;
          if (!add({ pagina: i, k: j++, trecho: trechoEm(t, a, b) })) break;
        }
        if (i >= inicio && busca.res.length > achadosAntes) irPrimeiro();
        achadosAntes = busca.res.length;
        if (k % 25 === 24) { mostrarQtdBusca(); await ocioso(60); }
      }
    } else if (epub) {
      const book = epub.book;
      const itens = book.spine.spineItems || [];
      const atualIdx = (() => { try { return epub.rend.currentLocation().start.index; } catch (e) { return 0; } })();
      for (const sec of itens) {
        if (!vivo() || !epub || epub.book !== book) return;
        let doc = null;
        try { await sec.load(book.load.bind(book)); doc = sec.document; } catch (e) { continue; }
        if (!doc || !doc.body) { try { sec.unload(); } catch (e) {} continue; }
        const { txt, nos } = textoComNos(doc.body, true);
        const { n: tn, m } = normMapa(txt);
        for (const pos of ocorrencias(tn, q)) {
          const a = m[pos], b = m[pos + q.length - 1] + 1;
          const rg = faixaNoTexto(doc, nos, a, b); if (!rg) continue;
          let cfi = null; try { cfi = sec.cfiFromRange(rg); } catch (e) {}
          if (!cfi) continue;
          if (!add({ cfi, indice: sec.index, trecho: trechoEm(txt, a, b) })) break;
        }
        try { sec.unload(); } catch (e) {}
        if (sec.index >= atualIdx) irPrimeiro();
        mostrarQtdBusca();
        await ocioso(40);
      }
    }
  } catch (e) { console.warn('busca', e); }
  if (!vivo()) return;
  busca.procurando = false;
  if (primeiro && busca.res.length) irPrimeiro();
  mostrarQtdBusca();
}
function itemListaBusca(r, k) {
  const b = document.createElement('button'); b.className = 'busca-item'; b.dataset.k = k;
  const onde = document.createElement('span'); onde.className = 'onde';
  onde.textContent = r.pagina ? 'pág. ' + r.pagina : (capituloPorIndice(r.indice) || 'Trecho');
  const t = document.createElement('span'); t.className = 'trecho';
  const mk = document.createElement('mark'); mk.textContent = r.trecho.achado;
  t.append(r.trecho.antes, mk, r.trecho.depois);
  b.append(onde, t);
  b.onclick = () => { irResultado(k); if (ehMovel()) listaBusca(false); };
  $('#busca-lista').appendChild(b);
}
function listaBusca(abrir) {
  const l = $('#busca-lista');
  if (abrir === undefined) abrir = l.hidden;
  l.hidden = !abrir || !busca.res.length; $('#busca-lista-bt').setAttribute('aria-expanded', String(!l.hidden));
}
async function irResultado(k) {
  if (!busca.res.length) return;
  k = ((k % busca.res.length) + busca.res.length) % busca.res.length;
  busca.i = k; mostrarQtdBusca();
  document.querySelectorAll('.busca-item.atual').forEach(x => x.classList.remove('atual'));
  const it = $('#busca-lista').querySelector(`.busca-item[data-k="${k}"]`);
  if (it) { it.classList.add('atual'); it.scrollIntoView({ block: 'nearest' }); }
  const r = busca.res[k];
  if (pdf && r.pagina) {
    const ja = pdf.renderizadas.has(r.pagina);
    if (paginaAtualPDF() !== r.pagina || !ja) irPaginaPDF(r.pagina, true);
    document.querySelectorAll('.camada-busca').forEach((c, i) => { const p = +c.closest('.pagina').dataset.p; if (p !== r.pagina) desenharBuscaPDF(p); });
    // espera a página aparecer (texto pronto) para destacar e centralizar
    for (let t = 0; t < 40; t++) {
      if (!pdf) return;
      const d = pdf.paginas[r.pagina - 1], tl = d && d.querySelector('.textLayer');
      if (tl && tl.childNodes.length) break;
      await esperaMs(75);
    }
    desenharBuscaPDF(r.pagina, true);
  } else if (epub && r.cfi) {
    tirarAnotacaoBusca();
    try {
      await epub.rend.display(r.cfi);
      epub.rend.annotations.underline(r.cfi, {}, null, 'mrb-busca', { fill: '#ff9632', 'fill-opacity': '0.42', 'mix-blend-mode': 'multiply', stroke: '#ff7a00', 'stroke-opacity': '0.9' });
      busca.anotacao = r.cfi;
    } catch (e) { console.warn('busca epub', e); }
  }
}
/* destaca na página do PDF as ocorrências do termo (chamado também quando a página é desenhada) */
function buscaNaPaginaPDF(i) { if (busca.termo && !$('#busca').hidden) desenharBuscaPDF(i); }
function desenharBuscaPDF(i, rolar) {
  if (!pdf) return;
  const d = pdf.paginas[i - 1]; if (!d) return;
  const camada = d.querySelector('.camada-busca'), tl = d.querySelector('.textLayer'), pc = d.querySelector('.pc');
  if (!camada || !tl || !pc) return;
  camada.replaceChildren();
  const q = busca.termo; if (!q) return;
  const { txt, nos } = textoComNos(tl, false);
  const { n, m } = normMapa(txt);
  const pr = pc.getBoundingClientRect();
  const atualR = busca.res[busca.i];
  let k = 0, alvo = null;
  for (const pos of ocorrencias(n, q, 400)) {
    const a = m[pos], b = m[pos + q.length - 1] + 1;
    const rg = faixaNoTexto(document, nos, a, b);
    if (!rg) { k++; continue; }
    const eAtual = atualR && atualR.pagina === i && atualR.k === k;
    for (const r of rg.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      const el = document.createElement('div'); el.className = 'achado' + (eAtual ? ' atual' : '');
      Object.assign(el.style, { left: (r.left - pr.left) / pr.width * 100 + '%', top: (r.top - pr.top) / pr.height * 100 + '%', width: r.width / pr.width * 100 + '%', height: r.height / pr.height * 100 + '%' });
      camada.appendChild(el);
      if (eAtual && !alvo) alvo = el;
    }
    k++;
  }
  if (rolar && alvo) alvo.scrollIntoView({ block: 'center', inline: 'nearest' });
}
(() => {
  const inp = $('#busca-txt');
  let t = null;
  inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => buscar(inp.value), 280); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (normTermo(inp.value) !== busca.termo) { clearTimeout(t); buscar(inp.value); return; }
      irResultado(busca.i + (e.shiftKey ? -1 : 1));
    } else if (e.key === 'Escape') { e.stopPropagation(); fecharBusca(); }
  });
  $('#busca-prox').onclick = () => irResultado(busca.i + 1);
  $('#busca-ant').onclick = () => irResultado(busca.i - 1);
  $('#busca-fechar').onclick = () => fecharBusca();
  $('#busca-lista-bt').onclick = () => listaBusca();
  $('#bt-busca').onclick = () => ($('#busca').hidden ? abrirBusca() : fecharBusca());
})();

/* ================= links do PDF, prévia e "voltar" ================= */
const historicoLinks = [];
async function destinoPDF(dest) {
  if (!pdf) return null;
  if (typeof dest === 'string') dest = await pdf.doc.getDestination(dest);
  if (!Array.isArray(dest) || !dest.length) return null;
  const ref = dest[0];
  let idx = null;
  if (ref && typeof ref === 'object') idx = await pdf.doc.getPageIndex(ref);
  else if (Number.isInteger(ref)) idx = ref;
  if (idx == null || idx < 0 || idx >= pdf.doc.numPages) return null;
  const tipo = dest[1] && dest[1].name;
  let x = null, y = null;
  if (tipo === 'XYZ') { x = dest[2]; y = dest[3]; }
  else if (tipo === 'FitH' || tipo === 'FitBH') y = dest[2];
  else if (tipo === 'FitR') { x = dest[2]; y = dest[5]; }
  let fy = null;
  if (typeof y === 'number') {
    const pg = await pdf.doc.getPage(idx + 1), v = pg.getViewport({ scale: 1 });
    fy = Math.max(0, Math.min(1, v.convertToViewportPoint(typeof x === 'number' ? x : 0, y)[1] / v.height));
  }
  return { pagina: idx + 1, fy };
}
async function linksPDF(i, page, pc) {
  const anns = await page.getAnnotations({ intent: 'display' });
  if (!pdf || !pdf.renderizadas.has(i)) return;
  const links = anns.filter(a => a.subtype === 'Link' && (a.dest || a.url || a.unsafeUrl) && Array.isArray(a.rect));
  pc.querySelectorAll('.camada-links').forEach(x => x.remove());
  if (!links.length) return;
  const vp = page.getViewport({ scale: 1 });
  const camada = document.createElement('div'); camada.className = 'camada-links';
  for (const a of links) {
    const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect);
    const el = document.createElement('a'); el.className = 'link-pdf'; el.draggable = false;
    Object.assign(el.style, { left: Math.min(x1, x2) / vp.width * 100 + '%', top: Math.min(y1, y2) / vp.height * 100 + '%', width: Math.abs(x2 - x1) / vp.width * 100 + '%', height: Math.abs(y2 - y1) / vp.height * 100 + '%' });
    const url = a.url || a.unsafeUrl;
    if (url) {
      if (!/^(https?:|mailto:)/i.test(url)) continue;
      el.href = url; el.target = '_blank'; el.rel = 'noopener noreferrer'; el.title = url;
    } else {
      el.href = '#';
      el.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); esconderPrevia(); seguirDestinoPDF(a.dest); });
      el.addEventListener('pointerenter', ev => { if (ev.pointerType === 'mouse') agendarPrevia(() => previaPDF(a.dest, ev.clientX, ev.clientY)); });
      el.addEventListener('pointerleave', () => cancelarPrevia());
    }
    camada.appendChild(el);
  }
  pc.appendChild(camada);
}
async function seguirDestinoPDF(dest) {
  const d = await destinoPDF(dest).catch(() => null);
  if (!d) { aviso('Não encontrei o destino deste link.'); return; }
  const sc = $('#pdf-scroll');
  historicoLinks.push({ tipo: 'pdf', pagina: paginaAtualPDF(), topo: sc.scrollTop, escala: pdf.escala });
  if (historicoLinks.length > 50) historicoLinks.shift();
  irPaginaPDF(d.pagina, Math.abs(d.pagina - paginaAtualPDF()) > 3, d.fy);
  atualizarVoltar();
}
function atualizarVoltar() {
  const b = $('#bt-voltar-link'), h = historicoLinks[historicoLinks.length - 1];
  b.hidden = !h;
  if (h) b.lastChild.textContent = h.tipo === 'pdf' ? 'Voltar para a pág. ' + h.pagina : (h.pag ? 'Voltar para a pág. ' + h.pag : 'Voltar para onde eu estava');
  b.title = 'Voltar (Alt+←)';
}
function voltarLink() {
  const h = historicoLinks.pop(); if (!h) return;
  if (h.tipo === 'pdf' && pdf) {
    if (Math.abs(h.escala - pdf.escala) < 0.001) $('#pdf-scroll').scrollTo({ top: h.topo });
    else irPaginaPDF(h.pagina, true);
  } else if (h.tipo === 'epub' && epub) epub.rend.display(h.cfi);
  atualizarVoltar();
}
$('#bt-voltar-link').onclick = voltarLink;

/* prévia ao passar o mouse sobre um link interno (referência, figura, nota) */
let tPrevia = null, previaPedido = 0;
function agendarPrevia(fn) { clearTimeout(tPrevia); tPrevia = setTimeout(fn, 380); }
function cancelarPrevia() { clearTimeout(tPrevia); previaPedido++; setTimeout(() => { if (!$('#previa').matches(':hover')) esconderPrevia(); }, 120); }
function esconderPrevia() { clearTimeout(tPrevia); const p = $('#previa'); if (p) { p.hidden = true; p.replaceChildren(); } }
$('#previa').addEventListener('pointerleave', () => esconderPrevia());
function posicionarPrevia(x, y) {
  const p = $('#previa'); p.hidden = false;
  const w = p.offsetWidth, h = p.offsetHeight;
  p.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
  p.style.top = (y + 18 + h > innerHeight - 8 ? Math.max(8, y - h - 14) : y + 18) + 'px';
}
async function previaPDF(dest, x, y) {
  const meu = ++previaPedido;
  const d = await destinoPDF(dest).catch(() => null);
  if (!d || meu !== previaPedido || !pdf) return;
  const pg = await pdf.doc.getPage(d.pagina);
  if (meu !== previaPedido || !pdf) return;
  const v1 = pg.getViewport({ scale: 1 }), c = cortePDF();
  const larg = Math.min(480, innerWidth - 24);
  const s = larg / (v1.width * (c.x1 - c.x0));
  const alt = Math.min(250, v1.height * s);
  let topo = d.fy != null ? d.fy * v1.height * s - 14 : c.y0 * v1.height * s;
  topo = Math.max(0, Math.min(topo, v1.height * s - alt));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vp = pg.getViewport({ scale: s * dpr, offsetX: -c.x0 * v1.width * s * dpr, offsetY: -topo * dpr });
  const cv = document.createElement('canvas'); cv.width = Math.round(larg * dpr); cv.height = Math.round(alt * dpr);
  cv.style.width = larg + 'px'; cv.style.height = alt + 'px';
  const ctx = cv.getContext('2d', { alpha: false }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise.catch(() => {});
  if (meu !== previaPedido) return;
  const p = $('#previa'); p.className = 'previa previa-pdf';
  const cab = document.createElement('div'); cab.className = 'previa-cab'; cab.textContent = 'pág. ' + d.pagina + ' · clique no link para ir até lá';
  p.replaceChildren(cab, cv);
  posicionarPrevia(x, y);
}

/* EPUB: links internos (notas de rodapé) guardam o "voltar" e mostram a nota ao passar o mouse */
function ganchosEPUB(contents) {
  const doc = contents.document, win = contents.window;
  doc.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); irCapitulo(e.key === 'ArrowRight' ? 1 : -1); } });
  const ehInterno = a => { const h = a.getAttribute('href') || ''; return h && !/^[a-z][a-z0-9+.-]*:/i.test(h); };
  doc.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !ehInterno(a) || !epub) return;
    esconderPrevia();
    const l = epub.rend.currentLocation();
    if (l && l.start) {
      historicoLinks.push({ tipo: 'epub', cfi: l.start.cfi, pag: $('#in-pagina').value || '' });
      if (historicoLinks.length > 50) historicoLinks.shift();
      setTimeout(atualizarVoltar, 50);
    }
  }, true);
  doc.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !ehInterno(a) || !(a.getAttribute('href') || '').includes('#')) return;
    const fr = win.frameElement ? win.frameElement.getBoundingClientRect() : { left: 0, top: 0 };
    agendarPrevia(() => previaEPUB(contents, a, fr.left + e.clientX, fr.top + e.clientY));
  });
  doc.addEventListener('pointerout', e => { const a = e.target.closest && e.target.closest('a[href]'); if (a) cancelarPrevia(); });
  // atalhos com o foco dentro do livro (Ctrl+F, Ctrl+D, Alt+←)
  doc.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey || e.altKey) && ['f', 'F', 'd', 'D', 'ArrowLeft'].includes(e.key)) teclas(e); });
  // atividade (para o tempo de leitura)
  doc.addEventListener('pointermove', () => est.atividade(), { passive: true });
  doc.addEventListener('wheel', () => est.atividade(), { passive: true });
}
async function previaEPUB(contents, a, x, y) {
  const meu = ++previaPedido;
  if (!epub) return;
  const href = a.getAttribute('href'), i = href.indexOf('#');
  const arq = href.slice(0, i), id = decodeURIComponent(href.slice(i + 1));
  let alvo = null, docAlvo = null, secCarregada = null;
  try {
    if (!arq) { docAlvo = contents.document; }
    else {
      const sec = epub.book.spine.get(contents.sectionIndex);
      const base = 'http://l/' + String((sec && (sec.url || sec.href)) || '').replace(/^\//, '');
      const caminho = new URL(arq, base).pathname;
      const outro = (epub.book.spine.spineItems || []).find(s => new URL(String(s.url || s.href || '').replace(/^\//, ''), 'http://l/').pathname === caminho);
      if (outro) { await outro.load(epub.book.load.bind(epub.book)); docAlvo = outro.document; secCarregada = outro; }
    }
    if (docAlvo) alvo = docAlvo.getElementById(id) || docAlvo.querySelector(`[name="${CSS.escape(id)}"]`);
  } catch (e) {}
  if (meu !== previaPedido || !alvo) { if (secCarregada) try { secCarregada.unload(); } catch (e) {} return; }
  let bloco = alvo.closest('aside,li,p,dd,div,section,td') || alvo;
  if ((bloco.textContent || '').trim().length < 3 && bloco.parentElement) bloco = bloco.parentElement.closest('aside,li,p,dd,div,section') || bloco;
  let t = (bloco.textContent || '').replace(/\s+/g, ' ').trim();
  if (secCarregada) try { secCarregada.unload(); } catch (e) {}
  if (!t) return;
  if (t.length > 700) t = t.slice(0, 700) + '…';
  const p = $('#previa'); p.className = 'previa previa-txt';
  const cab = document.createElement('div'); cab.className = 'previa-cab'; cab.textContent = 'Nota · clique no link para ir até ela';
  const corpo = document.createElement('div'); corpo.className = 'previa-corpo'; corpo.textContent = t;
  p.replaceChildren(cab, corpo);
  posicionarPrevia(x, y);
}

/* ================= exibição do PDF: duas páginas, ajuste, recorte ================= */
function mudarExibicaoPDF(mudar) {
  if (!pdf || !reg) return;
  const n = paginaAtualPDF();
  mudar();
  if (pdf.ajuste) pdf.escala = escalaAjuste(pdf.ajuste, n);
  reg.pos.zoom = pdf.escala;
  if (pdf.duas) reg.pos.duas = 1; else delete reg.pos.duas;
  if (pdf.ajuste) reg.pos.ajuste = pdf.ajuste; else delete reg.pos.ajuste;
  if (pdf.recorte) reg.pos.recorte = pdf.recorte; else delete reg.pos.recorte;
  reg.ultima = Date.now(); sujo(); gravar();
  montarPDF(n);
}
/* mede as margens brancas de algumas páginas e escolhe um recorte que serve para todas */
async function medirRecortePDF() {
  const doc = pdf.doc, n = doc.numPages;
  const amostra = [];
  for (let i = Math.min(2, n); i <= n && amostra.length < 8; i += Math.max(1, Math.floor(n / 8))) amostra.push(i);
  if (!amostra.length) amostra.push(1);
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const i of amostra) {
    const pg = await doc.getPage(i);
    const v1 = pg.getViewport({ scale: 1 });
    const s = 300 / v1.width, vp = pg.getViewport({ scale: s });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    const { data, width: W, height: H } = ctx.getImageData(0, 0, cv.width, cv.height);
    let a = W, b = H, c = -1, d = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = (y * W + x) * 4;
        if (data[k] < 235 || data[k + 1] < 235 || data[k + 2] < 235) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
      }
    }
    if (c < 0) continue;
    x0 = Math.min(x0, a / W); y0 = Math.min(y0, b / H); x1 = Math.max(x1, (c + 1) / W); y1 = Math.max(y1, (d + 1) / H);
  }
  if (x1 <= x0 || y1 <= y0) return null;
  const folga = 0.02;
  const r = { x0: Math.max(0, x0 - folga), y0: Math.max(0, y0 - folga), x1: Math.min(1, x1 + folga), y1: Math.min(1, y1 + folga) };
  if (r.x1 - r.x0 > 0.96 && r.y1 - r.y0 > 0.96) return 'sem-margem';
  if (r.x1 - r.x0 < 0.3 || r.y1 - r.y0 < 0.3) return null;
  return r;
}
async function alternarRecortePDF() {
  if (!pdf) return;
  if (pdf.recorte) { mudarExibicaoPDF(() => { pdf.recorte = null; }); aviso('Margens de volta'); return; }
  carregando(true, 'Medindo as margens…');
  let r = null;
  try { r = await medirRecortePDF(); } catch (e) { console.warn(e); }
  carregando(false);
  if (r === 'sem-margem') { aviso('Este PDF quase não tem margem branca para recortar.'); return; }
  if (!r) { aviso('Não consegui medir as margens deste PDF.'); return; }
  mudarExibicaoPDF(() => { pdf.recorte = r; if (!pdf.ajuste) pdf.ajuste = 'largura'; });
  aviso('Margens brancas recortadas');
}

/* ================= ficha do arquivo, citação e referências ================= */
function parseAutores(txt) {
  return String(txt || '').split(/\s*;\s*/).map(a => a.trim()).filter(Boolean).map(a => {
    if (a.includes(',')) { const [s, ...n] = a.split(','); return { sobrenome: s.trim(), nome: n.join(',').trim() }; }
    const p = a.split(/\s+/);
    const part = new Set(['de', 'da', 'do', 'dos', 'das', 'van', 'von', 'der', 'del', 'la', 'le', 'di']);
    let k = p.length - 1;
    while (k > 0 && part.has(p[k - 1].toLowerCase()) && k > 1) k--;
    return { sobrenome: p.slice(k).join(' '), nome: p.slice(0, k).join(' ') };
  });
}
function autorCurto(r) {
  const f = r.ficha; if (!f || !f.autores) return '';
  const a = parseAutores(f.autores); if (!a.length) return '';
  const quem = a.length === 1 ? a[0].sobrenome : a.length === 2 ? a[0].sobrenome + ' e ' + a[1].sobrenome : a[0].sobrenome + ' et al.';
  return quem + (f.ano ? ', ' + f.ano : '');
}
/* normaliza autores vindos dos metadados ("Ana Silva and João Souza", "Silva, A.; Souza, J.") */
function autoresDeTexto(t) {
  t = String(t || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  let partes;
  if (t.includes(';')) partes = t.split(';');
  else if (/\s(and|e|&)\s/i.test(t) || (t.split(',').length > 2)) partes = t.split(/,\s*(?:and|e|&)\s+|\s+(?:and|e|&)\s+|,\s*/i);
  else partes = [t];
  return partes.map(x => x.trim()).filter(x => x && x.length > 1).slice(0, 30).join('; ');
}
const TITULO_RUIM = /^(microsoft (word|powerpoint)|untitled|sem t[ií]tulo|document\d*|doc\d+|\S+\.(docx?|pdf|tex|indd|dvi|qxd))\b|^\s*$/i;
async function fichaAutomatica() {
  const r = reg; if (!r || r.ficha) return;
  const f = {};
  if (pdf) {
    const docAtual = pdf.doc;
    const md = await docAtual.getMetadata().catch(() => null);
    const info = (md && md.info) || {}, x = md && md.metadata;
    const xmp = k => { try { const v = x && x.get(k); return Array.isArray(v) ? v.join('; ') : v; } catch (e) { return null; } };
    const titulo = xmp('dc:title') || info.Title;
    if (titulo && !TITULO_RUIM.test(titulo) && titulo.length > 3) f.titulo = String(titulo).trim();
    const autores = xmp('dc:creator') || info.Author;
    const au = String(autores || '').trim();
    // nomes de programas e de usuários do computador não são autores
    if (au && !/^(user|usu[aá]rio|admin|author|autor|owner|unknown|desconhecido)$/i.test(au) && !/python|docx|microsoft|adobe|acrobat|latex|pdftex|tex\b|office|writer|calibre|ghostscript|quartz|pdf|scanner|epson|canon|hp\b/i.test(au) && !/^[a-z0-9._-]+$/.test(au)) f.autores = autoresDeTexto(au);
    const revista = xmp('prism:publicationName') || xmp('prism:publicationname');
    if (revista) f.revista = String(revista).trim();
    const vol = xmp('prism:volume'); if (vol) f.volume = String(vol).trim();
    let doi = xmp('prism:doi') || xmp('dc:identifier');
    const data = xmp('prism:coverDate') || xmp('prism:coverdate') || xmp('dc:date') || '';
    let m = /(19|20)\d{2}/.exec(String(data)); if (m) f.ano = m[0];
    // DOI escrito na primeira página
    if (!doi || !/^10\./.test(String(doi).replace(/^doi:\s*/i, ''))) {
      try { const t = await textoPaginaPDF(1); m = /\b(10\.\d{4,9}\/[^\s"<>,;]+)/i.exec(t); if (m) doi = m[1]; } catch (e) {}
    }
    if (doi) { doi = String(doi).replace(/^(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)/i, '').replace(/[.)\]]+$/, ''); if (/^10\.\d{4,9}\//.test(doi)) f.doi = doi; }
    // data de criação do arquivo como último recurso (só se não for deste ano: aí costuma ser a data em que o PDF foi gerado)
    if (!f.ano) { const c = /D:(\d{4})/.exec(info.CreationDate || ''); if (c && +c[1] > 1980 && +c[1] < new Date().getFullYear()) f.ano = c[1]; }
    if (!pdf || pdf.doc !== docAtual) return;
  } else if (epub) {
    const meta = await epub.book.loaded.metadata.catch(() => null);
    if (meta) {
      if (meta.title && !TITULO_RUIM.test(meta.title)) f.titulo = meta.title.trim();
      if (meta.creator) f.autores = autoresDeTexto(meta.creator);
      if (meta.publisher) f.revista = meta.publisher.trim();
      const m = /(1[5-9]|20)\d{2}/.exec(meta.pubdate || ''); if (m) f.ano = m[0];
      const id = String(meta.identifier || ''); const d = /(10\.\d{4,9}\/\S+)/.exec(id); if (d) f.doi = d[1];
    }
  }
  if (reg !== r || r.ficha) return;
  f.origem = 'auto';
  r.ficha = f; tocar(r); gravar();
}
async function editarFicha(r) {
  r = r || reg; if (!r) return;
  const f = r.ficha || {};
  const v = await dialogo({
    titulo: 'Ficha de “' + semExt(r.nome) + '”', largo: true,
    texto: f.origem === 'auto' ? 'Preenchida com o que o arquivo informa. Confira e corrija se precisar: ela é usada na citação, na busca e para ordenar a biblioteca.' : 'Usada na citação (Citar), na referência, na busca e para ordenar a biblioteca. Todos os campos são opcionais.',
    campos: [
      { rotulo: 'Título', valor: f.titulo || '', max: 300, opcional: true },
      { rotulo: 'Autores (Sobrenome, Nome; separe vários com ponto e vírgula)', valor: f.autores || '', max: 800, opcional: true, dica: 'Silva, Ana; Souza, João' },
      { rotulo: 'Ano', valor: f.ano || '', max: 10, opcional: true, modo: 'numeric' },
      { rotulo: 'Revista (artigo) ou editora (livro)', valor: f.revista || '', max: 300, opcional: true },
      { rotulo: 'Volume e número', valor: f.volume || '', max: 60, opcional: true, dica: '12, n. 3' },
      { rotulo: 'Páginas', valor: f.paginas || '', max: 40, opcional: true, dica: '45-67' },
      { rotulo: 'DOI', valor: f.doi || '', max: 200, opcional: true, dica: '10.1000/xyz123' }
    ],
    ok: 'Salvar ficha'
  });
  if (!v) return;
  const [titulo, autores, ano, revista, volume, paginas, doi] = v;
  const nova = { titulo, autores: autoresDeTexto(autores), ano, revista, volume, paginas, doi: doi.replace(/^(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)/i, ''), origem: 'manual' };
  for (const k of Object.keys(nova)) if (!nova[k]) delete nova[k];
  r.ficha = nova; tocar(r); gravar();
  aviso('Ficha salva');
  if (!$('#bib-wrap').hidden) desenharLivros();
}
function estiloCitacao() { return dados.prefs.citacao === 'apa' ? 'apa' : 'abnt'; }
function citacaoCurta(r, pagina) {
  const f = (r && r.ficha) || {}, estilo = estiloCitacao();
  const aut = parseAutores(f.autores);
  let quem;
  if (!aut.length) {
    const tit = (f.titulo || semExt(r.nome)).split(/\s+/).slice(0, 3).join(' ');
    quem = estilo === 'abnt' ? tit.toUpperCase() + (tit.split(/\s+/).length < (f.titulo || semExt(r.nome)).split(/\s+/).length ? '…' : '') : tit;
  } else {
    const ss = aut.map(a => estilo === 'abnt' ? a.sobrenome.toUpperCase() : a.sobrenome);
    quem = ss.length === 1 ? ss[0] : ss.length === 2 ? (estilo === 'abnt' ? ss[0] + '; ' + ss[1] : ss[0] + ' & ' + ss[1]) : ss[0] + ' et al.';
  }
  const ano = f.ano || (estilo === 'abnt' ? 's.d.' : 'n.d.');
  return '(' + quem + ', ' + ano + (pagina ? ', p. ' + pagina : '') + ')';
}
function iniciais(nome) { return nome.split(/[\s-]+/).filter(Boolean).map(p => p[0].toUpperCase() + '.').join(' '); }
function referenciaCompleta(r) {
  const f = r.ficha || {}, aut = parseAutores(f.autores), estilo = estiloCitacao();
  const titulo = f.titulo || semExt(r.nome);
  const doi = f.doi ? 'https://doi.org/' + f.doi : '';
  if (estilo === 'apa') {
    const autores = aut.map(a => a.sobrenome + (a.nome ? ', ' + iniciais(a.nome) : ''));
    const quem = autores.length > 1 ? autores.slice(0, -1).join(', ') + ', & ' + autores[autores.length - 1] : autores[0] || '';
    return [quem ? quem + ' ' : '', '(' + (f.ano || 'n.d.') + '). ', titulo + '. ', f.revista ? f.revista + (f.volume ? ', ' + f.volume : '') + (f.paginas ? ', ' + f.paginas : '') + '. ' : '', doi].join('').trim();
  }
  const autores = aut.map(a => a.sobrenome.toUpperCase() + (a.nome ? ', ' + a.nome : ''));
  const quem = autores.length > 3 ? autores[0] + ' et al' : autores.join('; ');
  return [quem ? quem + '. ' : '', titulo + '. ', f.revista ? f.revista + ', ' : '', f.volume ? 'v. ' + f.volume + ', ' : '', f.paginas ? 'p. ' + f.paginas + ', ' : '', (f.ano || '[s.d.]') + '.', doi ? ' DOI: ' + doi + '.' : ''].join('').replace(/,\s*\./, '.').trim();
}
function paginaDaSelecao(p) {
  if (!p) return null;
  if (p.tipo === 'pdf') return p.pagina;
  if (epub && epub.locaisProntos && p.cfi) { try { const c = new ePub.CFI(p.cfi); c.collapse(true); return paginaDeCfi(c.toString()); } catch (e) {} }
  return null;
}
function copiarTexto(t, msg) { navigator.clipboard.writeText(t).then(() => aviso(msg || 'Copiado'), () => aviso('Não consegui copiar.')); }
$('#bt-citar').onclick = () => {
  if (!pendente || !reg) return;
  const pag = paginaDaSelecao(pendente);
  copiarTexto('“' + pendente.texto + '” ' + citacaoCurta(reg, pag), !(reg.ficha && reg.ficha.autores) ? 'Copiado. Dica: preencha a ficha (⋯ › Ficha) para sair com autor e ano.' : 'Trecho copiado com a citação');
  esconderMenus();
};

/* ================= exportar anotações ================= */
function ordenadas() { return reg.marcas.slice().sort((a, b) => ordemMarca(a) - ordemMarca(b)); }
const NOME_COR = { amarelo: 'amarelo', verde: 'verde', rosa: 'rosa', azul: 'azul' };
function markdownDoLivro(r, marcas, comCabecalho = true) {
  const f = r.ficha || {};
  let t = '';
  if (comCabecalho) {
    t += '---\n';
    t += 'titulo: "' + (f.titulo || semExt(r.nome)).replace(/"/g, "'") + '"\n';
    if (f.autores) t += 'autores: "' + f.autores.replace(/"/g, "'") + '"\n';
    if (f.ano) t += 'ano: ' + f.ano + '\n';
    if (f.doi) t += 'doi: "' + f.doi + '"\n';
    if (r.etiquetas && r.etiquetas.length) t += 'etiquetas: [' + r.etiquetas.map(e => '"' + e.replace(/"/g, "'") + '"').join(', ') + ']\n';
    t += 'exportado: ' + hojeISO() + '\n---\n\n';
  }
  t += '# ' + (f.titulo || semExt(r.nome)) + '\n\n';
  if (f.autores || f.ano) t += '*' + referenciaCompleta(r) + '*\n\n';
  for (const m of marcas) {
    t += m.texto.split('\n').map(l => '> ' + l).join('\n') + '\n\n';
    const onde = m.pagina ? 'p. ' + m.pagina : (r === reg ? ondeMarca(m) : '');
    t += '— ' + [onde, NOME_COR[m.cor]].filter(Boolean).join(' · ') + '\n\n';
    if (m.nota) t += '**Nota:** ' + m.nota.replace(/\n/g, '  \n') + '\n\n';
    t += '---\n\n';
  }
  return t;
}
function bibtexDe(r) {
  const f = r.ficha || {}, aut = parseAutores(f.autores);
  const ascii = s => String(s || '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
  const chave = (ascii(aut[0] ? aut[0].sobrenome : 'semautor').replace(/[^A-Za-z]/g, '').toLowerCase() || 'semautor') + (f.ano || '') + (ascii((f.titulo || semExt(r.nome)).split(/\s+/).find(w => w.length > 3) || '').replace(/[^A-Za-z]/g, '').toLowerCase());
  const campos = [];
  const add = (k, v) => { if (v) campos.push('  ' + k + ' = {' + String(v).replace(/[{}]/g, '') + '}'); };
  add('author', aut.map(a => a.sobrenome + (a.nome ? ', ' + a.nome : '')).join(' and '));
  add('title', f.titulo || semExt(r.nome));
  add(r.tipo === 'pdf' ? 'journal' : 'publisher', f.revista);
  add('year', f.ano); add('volume', f.volume); add('pages', f.paginas ? f.paginas.replace(/\s*[-–]\s*/, '--') : ''); add('doi', f.doi);
  return '@' + (r.tipo === 'pdf' && f.revista ? 'article' : r.tipo === 'pdf' ? 'misc' : 'book') + '{' + chave + ',\n' + campos.join(',\n') + '\n}\n';
}
async function salvarTexto(nome, texto, tipo, msg) {
  const bytes = new TextEncoder().encode(texto);
  try { const onde = await API.salvar(nome, bytes, tipo); if (onde) aviso(msg || 'Arquivo salvo'); }
  catch (e) { console.error(e); aviso('Não consegui salvar o arquivo.'); }
}
function menuExportar(ancora) {
  if (!reg) return;
  const tem = reg.marcas.length > 0;
  const itens = [
    { secao: 'Anotações deste arquivo' },
    { rotulo: 'Markdown (.md) — Obsidian, Notion…', desativado: !tem, acao: () => salvarTexto(semExt(reg.nome) + ' - anotações.md', markdownDoLivro(reg, ordenadas()), 'md', 'Anotações exportadas em Markdown') },
    { rotulo: 'Texto simples (.txt)', desativado: !tem, acao: exportarTXT }
  ];
  if (pdf) itens.push({ rotulo: 'Cópia do PDF com as marcações', desativado: !tem, acao: exportarPDF });
  itens.push('-', { secao: 'Referência' },
    { rotulo: 'BibTeX (.bib) — Zotero, Mendeley, LaTeX', acao: () => salvarTexto(semExt(reg.nome) + '.bib', bibtexDe(reg), 'bib', 'Referência exportada') },
    { rotulo: 'Copiar a referência (' + (estiloCitacao() === 'apa' ? 'APA' : 'ABNT') + ')', acao: () => copiarTexto(referenciaCompleta(reg), 'Referência copiada') });
  if (!tem) itens.splice(1, 0, { secao: 'Ainda não há marcações neste arquivo.' });
  abrirMenu(ancora, itens);
}

/* ================= menu "mais opções" da leitura ================= */
function menuMaisOpcoes() {
  if (!reg) return;
  const itens = [];
  if (ehMovel()) itens.push({ rotulo: marcadorAqui() ? 'Tirar o marcador desta página' : 'Marcar esta página', acao: alternarMarcador }, '-');
  if (pdf) {
    itens.push({ secao: 'Exibição do PDF' },
      { rotulo: 'Uma página por vez', ativo: !pdf.duas, acao: () => mudarExibicaoPDF(() => { pdf.duas = false; }) },
      { rotulo: 'Duas páginas lado a lado', ativo: pdf.duas, acao: () => mudarExibicaoPDF(() => { pdf.duas = true; }) },
      '-',
      { rotulo: 'Ajustar à largura', ativo: pdf.ajuste === 'largura', acao: () => mudarExibicaoPDF(() => { pdf.ajuste = pdf.ajuste === 'largura' ? null : 'largura'; }) },
      { rotulo: 'Página inteira na tela', ativo: pdf.ajuste === 'altura', acao: () => mudarExibicaoPDF(() => { pdf.ajuste = pdf.ajuste === 'altura' ? null : 'altura'; }) },
      { rotulo: 'Recortar margens brancas', ativo: !!pdf.recorte, acao: alternarRecortePDF },
      '-');
  } else if (epub) {
    itens.push({ rotulo: 'Margens, linhas e alinhamento…', acao: () => popLayout(true) },
      { rotulo: epub.rolagem ? 'Virar páginas (em vez de rolar)' : 'Rolar o texto (em vez de virar páginas)', acao: () => mudarLayout('rolagem', epub.rolagem ? '0' : '1') }, '-');
  }
  itens.push({ secao: 'Navegar' },
    { rotulo: 'Folhear páginas (F)', acao: () => folhear() },
    { rotulo: 'Capítulos (S)', desativado: !sumario.itens.length, acao: () => popSumario(true) },
    { rotulo: lado.aberto ? 'Fechar o livro ao lado' : 'Abrir outro livro ao lado…', desativado: !lado.aberto && innerWidth < 900, acao: () => (lado.aberto ? fecharLado() : escolherLado()) },
    '-');
  itens.push({ secao: 'Este arquivo' },
    { rotulo: 'Ficha (autor, ano, DOI)…', acao: () => editarFicha(reg) },
    { rotulo: 'Etiquetas…', acao: () => editarEtiquetas(reg) },
    { rotulo: 'Exportar anotações…', acao: () => menuExportar($('#bt-mais-opcoes')) },

    { rotulo: voz.ativa ? 'Parar a leitura em voz alta' : 'Ler em voz alta a partir daqui', desativado: !('speechSynthesis' in window), acao: () => (voz.ativa ? voz.parar() : voz.iniciar()) },
    '-', { secao: 'Citação' },
    { rotulo: 'Estilo ABNT — (SILVA, 2021, p. 4)', ativo: estiloCitacao() === 'abnt', acao: () => { dados.prefs.citacao = 'abnt'; gravar(); } },
    { rotulo: 'Estilo APA — (Silva, 2021, p. 4)', ativo: estiloCitacao() === 'apa', acao: () => { dados.prefs.citacao = 'apa'; gravar(); } });
  abrirMenu($('#bt-mais-opcoes'), itens);
}
$('#bt-mais-opcoes').onclick = menuMaisOpcoes;

/* ================= biblioteca: busca, filtros, ordem e etiquetas ================= */
let buscaBib = '';
const GRUPO_TIPO = { pdf: 'pdf', epub: 'epub', docx: 'word', doc: 'word', txt: 'texto', md: 'texto', html: 'texto' };
function prefsFiltro() { const f = dados.prefs.filtros; return f && typeof f === 'object' ? f : (dados.prefs.filtros = {}); }
function filtrosAtivos() { const f = prefsFiltro(); return !!(buscaBib || f.tipo || f.estado || f.etiqueta); }
function todasEtiquetas() {
  const c = new Map();
  for (const r of Object.values(dados.livros)) if (!r.apagado) for (const t of r.etiquetas || []) c.set(t, (c.get(t) || 0) + 1);
  return [...c.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
}
function filtrarLivros(lista) {
  const f = prefsFiltro();
  const q = normTermo(buscaBib);
  let out = lista.filter(r => {
    if (f.tipo && GRUPO_TIPO[r.tipo] !== f.tipo) return false;
    if (f.estado === 'lido' && !r.lido) return false;
    if (f.estado === 'lendo' && (r.lido || !(r.progresso > 0.005))) return false;
    if (f.estado === 'novo' && (r.lido || r.progresso > 0.005)) return false;
    if (f.etiqueta && !(r.etiquetas || []).includes(f.etiqueta)) return false;
    if (q) {
      const fi = r.ficha || {};
      const alvo = normTermo([r.nome, fi.titulo, fi.autores, fi.ano, fi.revista, fi.doi, (r.etiquetas || []).join(' ')].filter(Boolean).join(' '));
      if (!q.split(' ').every(p => alvo.includes(p))) return false;
    }
    return true;
  });
  const titulo = r => normTermo((r.ficha && r.ficha.titulo) || semExt(r.nome));
  const autor = r => { const a = parseAutores(r.ficha && r.ficha.autores)[0]; return a ? normTermo(a.sobrenome + ' ' + a.nome) : '￿'; };
  const ordem = f.ordem || 'recentes';
  const cmp = {
    recentes: (a, b) => (b.ultima || 0) - (a.ultima || 0),
    titulo: (a, b) => titulo(a).localeCompare(titulo(b), 'pt-BR'),
    autor: (a, b) => autor(a).localeCompare(autor(b), 'pt-BR') || titulo(a).localeCompare(titulo(b), 'pt-BR'),
    ano: (a, b) => (parseInt((b.ficha && b.ficha.ano) || 0, 10) - parseInt((a.ficha && a.ficha.ano) || 0, 10)) || titulo(a).localeCompare(titulo(b), 'pt-BR'),
    progresso: (a, b) => ((b.lido ? 2 : b.progresso || 0) - (a.lido ? 2 : a.progresso || 0))
  }[ordem] || ((a, b) => (b.ultima || 0) - (a.ultima || 0));
  return out.sort(cmp);
}
function atualizarFiltros() {
  const f = prefsFiltro();
  $('#f-tipo').value = f.tipo || ''; $('#f-estado').value = f.estado || ''; $('#f-ordem').value = f.ordem || 'recentes';
  const sel = $('#f-etiqueta'), tags = todasEtiquetas();
  if (f.etiqueta && !tags.some(t => t[0] === f.etiqueta)) f.etiqueta = '';
  sel.replaceChildren(new Option('Todas as etiquetas', ''), ...tags.map(([t, n]) => new Option(t + ' (' + n + ')', t)));
  sel.value = f.etiqueta || '';
  sel.hidden = !tags.length;
  for (const id of ['#f-tipo', '#f-estado', '#f-etiqueta']) $(id).classList.toggle('ativo', !!$(id).value);
}
for (const [id, k] of [['#f-tipo', 'tipo'], ['#f-estado', 'estado'], ['#f-etiqueta', 'etiqueta'], ['#f-ordem', 'ordem']]) {
  $(id).addEventListener('change', e => { prefsFiltro()[k] = e.target.value; gravar(); desenharLivros(); e.target.blur(); });
}
(() => {
  let t = null;
  $('#bib-busca').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { buscaBib = e.target.value; desenharLivros(); }, 160); });
  $('#bib-busca').addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); e.target.value = ''; buscaBib = ''; desenharLivros(); } });
})();
async function editarEtiquetas(r) {
  r = r || reg; if (!r) return;
  const existentes = todasEtiquetas().map(t => t[0]);
  for (const t of r.etiquetas || []) if (!existentes.includes(t)) existentes.push(t);
  const v = await dialogo({
    titulo: 'Etiquetas de “' + semExt(r.nome) + '”',
    texto: existentes.length ? 'Marque as etiquetas deste livro ou crie novas. Um livro pode ter várias.' : 'Etiquetas organizam os livros por assunto (um livro pode ter várias, além da pasta). Separe várias com vírgula.',
    marcar: existentes.length ? { itens: existentes.map(t => ({ rotulo: t, valor: t, marcado: (r.etiquetas || []).includes(t) })) } : null,
    campos: [{ rotulo: 'Nova etiqueta (separe várias com vírgula)', valor: '', max: 400, opcional: true, dica: 'Tese, Metodologia' }],
    ok: 'Salvar'
  });
  if (!v) return;
  const campos = Array.isArray(v) ? v : v.campos, marcados = Array.isArray(v) ? [] : v.marcados;
  const novas = String(campos[0] || '').split(',').map(t => t.replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean);
  const lista = [...new Set([...marcados, ...novas])].slice(0, 30);
  if (lista.length) r.etiquetas = lista; else delete r.etiquetas;
  tocar(r); gravar();
  aviso(lista.length ? 'Etiquetas: ' + lista.join(', ') : 'Sem etiquetas');
  if (!$('#bib-wrap').hidden) desenharLivros();
}

/* ================= telas cheias (todas as anotações, estatísticas) ================= */
function abrirTela(titulo, acoes) {
  $('#tela-tit').textContent = titulo;
  $('#tela-acoes').replaceChildren(...(acoes || []));
  $('#tela').hidden = false;
  return $('#tela-corpo');
}
function fecharTela() { if (typeof folha !== 'undefined') { folha.gen++; if (folha.obs) { folha.obs.disconnect(); folha.obs = null; } folha.fila = []; } $('#tela-corpo').classList.remove('folhear-corpo'); $('#tela-corpo').onclick = null; $('#tela').hidden = true; $('#tela-corpo').replaceChildren(); $('#tela-acoes').replaceChildren(); }
$('#tela-fechar').onclick = fecharTela;
$('#tela').addEventListener('mousedown', e => { if (e.target === $('#tela')) fecharTela(); });

function telaTodasNotas(soLivro) {
  const campo = document.createElement('input'); campo.type = 'search'; campo.className = 'tela-busca'; campo.placeholder = 'Procurar nas marcações e notas'; campo.setAttribute('aria-label', 'Procurar nas marcações');
  const cor = document.createElement('select'); cor.className = 'sel'; cor.setAttribute('aria-label', 'Cor');
  cor.append(new Option('Todas as cores', ''), new Option('Só com nota', 'nota'), ...Object.keys(CORES).map(c => new Option(c[0].toUpperCase() + c.slice(1), c)));
  const exp = document.createElement('button'); exp.className = 'bt'; exp.textContent = 'Exportar (.md)';
  const corpo = abrirTela(soLivro && dados.livros[soLivro] ? 'Marcações de “' + semExt(dados.livros[soLivro].nome) + '”' : 'Todas as anotações', [campo, cor, exp]);
  const livros = Object.values(dados.livros).filter(r => !r.apagado && (r.marcas || []).length && (!soLivro || r.id === soLivro)).sort((a, b) => (b.ultima || 0) - (a.ultima || 0));
  let filtrados = [];
  const desenhar = () => {
    const q = normTermo(campo.value), c = cor.value;
    filtrados = [];
    const frag = document.createDocumentFragment();
    let total = 0;
    for (const r of livros) {
      const ms = r.marcas.filter(m => (!c || (c === 'nota' ? !!m.nota : m.cor === c)) && (!q || q.split(' ').every(p => normTermo(m.texto + ' ' + (m.nota || '')).includes(p))))
        .sort((a, b) => (a.pagina || 0) - (b.pagina || 0) || (a.criado || 0) - (b.criado || 0));
      if (!ms.length) continue;
      filtrados.push([r, ms]); total += ms.length;
      const g = document.createElement('section'); g.className = 'tn-livro';
      const h = document.createElement('h3'); h.textContent = (r.ficha && r.ficha.titulo) || semExt(r.nome);
      const sub = document.createElement('div'); sub.className = 'tn-sub'; sub.textContent = [autorCurto(r), ms.length + (ms.length > 1 ? ' marcações' : ' marcação')].filter(Boolean).join(' · ');
      g.append(h, sub);
      for (const m of ms) {
        const it = document.createElement('button'); it.className = 'nota-item tn-item ' + m.cor;
        it.innerHTML = '<span class="onde"></span><span class="trecho"></span>' + (m.nota ? '<span class="txt"></span>' : '');
        it.querySelector('.onde').textContent = (m.pagina ? 'Pág. ' + m.pagina + ' · ' : '') + dataBR(m.criado || m.alterada || Date.now()).split(' ')[0] + (m.nota ? ' · com nota' : '');
        it.querySelector('.trecho').textContent = '“' + m.texto + '”';
        if (m.nota) it.querySelector('.txt').textContent = m.nota;
        it.onclick = () => { fecharTela(); if (atual && atual.id === r.id) irParaMarca(m.id); else { irDepoisDeAbrir = { marca: m.id }; abrirLivro(r.id); } };
        g.appendChild(it);
      }
      frag.appendChild(g);
    }
    if (!total) { const p = document.createElement('p'); p.className = 'vazio'; p.textContent = livros.length ? 'Nenhuma marcação com esse filtro.' : 'Você ainda não fez marcações. Selecione um trecho em qualquer livro para destacar ou escrever uma nota.'; frag.appendChild(p); }
    corpo.replaceChildren(frag);
    exp.disabled = !total;
  };
  let t = null;
  campo.oninput = () => { clearTimeout(t); t = setTimeout(desenhar, 150); };
  cor.onchange = desenhar;
  exp.onclick = () => {
    const md = filtrados.map(([r, ms]) => markdownDoLivro(r, ms, false)).join('\n');
    salvarTexto(soLivro ? semExt(dados.livros[soLivro].nome) + ' - anotações.md' : 'Mr. B Reader - todas as anotações ' + hojeISO() + '.md', md, 'md', 'Anotações exportadas');
  };
  desenhar();
  setTimeout(() => campo.focus(), 50);
}
$('#bt-todas-notas').onclick = () => telaTodasNotas();

/* ================= marcadores de página ================= */
function marcadorAqui() {
  if (!reg || !reg.marcadores) return null;
  if (pdf) { const p = paginaAtualPDF(); return reg.marcadores.find(m => m.pagina === p) || null; }
  if (epub) {
    const l = epub.rend.currentLocation(); if (!l || !l.start) return null;
    return reg.marcadores.find(m => m.cfi && (m.cfi === l.start.cfi || naTela(m.cfi, l))) || null;
  }
  return null;
}
function atualizarBotaoMarcador() {
  const b = $('#bt-marcador'), m = !!marcadorAqui();
  b.classList.toggle('ativo', m); b.setAttribute('aria-pressed', String(m));
  b.title = m ? 'Tirar o marcador desta página (Ctrl+D)' : 'Marcar esta página (Ctrl+D)';
}
function rotuloMarcador() {
  if (pdf) return '';
  try {
    const l = epub.rend.currentLocation(), rg = epub.rend.getRange(l.start.cfi);
    let t = '';
    if (rg) { const n = rg.startContainer; t = (n.nodeType === 3 ? n.data.slice(rg.startOffset) : n.textContent) || ''; if (t.trim().length < 20 && n.parentElement) t = n.parentElement.closest(BLOCOS).textContent || t; }
    t = t.replace(/\s+/g, ' ').trim().slice(0, 110);
    const cap = capituloEPUB(l);
    return (cap ? cap + ' — ' : '') + t;
  } catch (e) { return ''; }
}
function alternarMarcador() {
  if (!reg || (!pdf && !epub)) return;
  const ja = marcadorAqui();
  reg.marcadores = reg.marcadores || [];
  if (ja) {
    reg.marcadores = reg.marcadores.filter(m => m.id !== ja.id);
    reg.marcadoresApagados = reg.marcadoresApagados || {}; reg.marcadoresApagados[ja.id] = Date.now();
    aviso('Marcador removido');
  } else {
    const m = { id: uid(), criado: Date.now(), alterada: Date.now(), rotulo: rotuloMarcador() };
    if (pdf) m.pagina = paginaAtualPDF();
    else { const l = epub.rend.currentLocation(); if (!l || !l.start) return; m.cfi = l.start.cfi; }
    reg.marcadores.push(m);
    aviso('Página marcada');
  }
  if (!reg.marcadores.length) delete reg.marcadores;
  sujo(); gravar();
  atualizarBotaoMarcador(); atualizarListaMarcadores();
}
$('#bt-marcador').onclick = alternarMarcador;
function posMarcador(m) {
  if (m.pagina) return m.pagina;
  if (epub && epub.locaisProntos) { try { return epub.book.locations.percentageFromCfi(m.cfi) * 1e6; } catch (e) {} }
  return m.criado;
}
function atualizarListaMarcadores() {
  const box = $('#lista-marcadores');
  const ms = reg && reg.marcadores ? reg.marcadores.slice().sort((a, b) => posMarcador(a) - posMarcador(b)) : [];
  $('#qtd-marcadores').textContent = ms.length ? '(' + ms.length + ')' : '';
  $('#sem-marcadores').hidden = ms.length > 0;
  const frag = document.createDocumentFragment();
  for (const m of ms) {
    const it = document.createElement('div'); it.className = 'marcador-item'; it.tabIndex = 0;
    let onde = m.pagina ? 'Pág. ' + m.pagina : '';
    if (!onde && epub && epub.locaisProntos) { try { onde = 'Pág. ' + paginaDeCfi(m.cfi); } catch (e) {} }
    it.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/></svg><span class="mi-txt"><span class="onde"></span><span class="rot"></span></span><button class="mi-x" title="Tirar marcador" aria-label="Tirar marcador"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
    it.querySelector('.onde').textContent = [onde, dataBR(m.criado).split(' ')[0]].filter(Boolean).join(' · ');
    it.querySelector('.rot').textContent = m.rotulo || '';
    const ir = () => { if (m.pagina) irPaginaPDF(m.pagina, true); else if (epub) epub.rend.display(m.cfi); if (ehMovel()) painel(false); };
    it.onclick = e => {
      if (e.target.closest('.mi-x')) {
        reg.marcadores = reg.marcadores.filter(x => x.id !== m.id); if (!reg.marcadores.length) delete reg.marcadores;
        reg.marcadoresApagados = reg.marcadoresApagados || {}; reg.marcadoresApagados[m.id] = Date.now();
        sujo(); gravar(); atualizarListaMarcadores(); atualizarBotaoMarcador(); return;
      }
      ir();
    };
    it.onkeydown = e => { if (e.key === 'Enter') ir(); };
    frag.appendChild(it);
  }
  box.replaceChildren(frag);
}

/* ================= seleção: definir, traduzir, pesquisar, ouvir ================= */
$('#bt-sel-mais').onclick = () => {
  if (!pendente) return;
  const t = pendente.texto.trim(), curto = t.split(/\s+/).length <= 3 && t.length <= 60;
  const p = pendente;
  const itens = [];
  if (curto) itens.push({ rotulo: 'Definir “' + t + '”', acao: () => abrirExterno('https://www.google.com/search?hl=pt-BR&q=' + encodeURIComponent('define ' + t)) });
  itens.push(
    { rotulo: 'Traduzir para o português', acao: () => abrirExterno('https://translate.google.com/?sl=auto&tl=pt&op=translate&text=' + encodeURIComponent(t.slice(0, 4500))) },
    { rotulo: 'Traduzir para o inglês', acao: () => abrirExterno('https://translate.google.com/?sl=auto&tl=en&op=translate&text=' + encodeURIComponent(t.slice(0, 4500))) },
    { rotulo: 'Pesquisar na internet', acao: () => abrirExterno('https://www.google.com/search?q=' + encodeURIComponent(t.slice(0, 300))) },
    { rotulo: 'Procurar no arquivo', acao: () => abrirBusca(t.slice(0, 120)) }
  );
  if ('speechSynthesis' in window) itens.push({ rotulo: 'Ouvir este trecho', acao: () => voz.falarTrecho(p.texto) });
  itens.push('-', { secao: 'Abre no navegador. Só o trecho escolhido é enviado.' });
  abrirMenu($('#bt-sel-mais'), itens);
};

/* ================= leitura em voz alta ================= */
const voz = {
  ativa: false, pausada: false, frases: [], i: 0, rodada: 0, anot: null, pagina: 0,
  vozes() { return 'speechSynthesis' in window ? speechSynthesis.getVoices() : []; },
  escolhida() {
    const vs = this.vozes(), pref = dados.prefs.voz && dados.prefs.voz.nome;
    return vs.find(v => v.name === pref) || vs.find(v => /^pt-BR/i.test(v.lang)) || vs.find(v => /^pt/i.test(v.lang)) || vs.find(v => v.default) || vs[0] || null;
  },
  velocidade() { const v = dados.prefs.voz && +dados.prefs.voz.vel; return v >= 0.6 && v <= 2.2 ? v : 1; },
  montarControles() {
    const sel = $('#voz-sel'), vs = this.vozes(), e = this.escolhida();
    const ord = vs.slice().sort((a, b) => (/^pt/i.test(b.lang) - /^pt/i.test(a.lang)) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
    sel.replaceChildren(...ord.map(v => { const o = new Option(v.name.replace(/^(Microsoft|Google)\s+/, '') + ' (' + v.lang + ')', v.name); return o; }));
    if (e) sel.value = e.name;
    sel.hidden = !vs.length;
    $('#voz-vel').value = this.velocidade(); $('#voz-vel-txt').textContent = this.velocidade().toFixed(1).replace('.', ',') + '×';
    this.botao();
  },
  botao() {
    const b = $('#voz-tocar');
    b.innerHTML = this.pausada ? '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5.5v13M16 5.5v13"/></svg>';
    b.title = this.pausada ? 'Continuar' : 'Pausar';
  },
  dividir(t) {
    const out = [];
    for (const f of String(t).replace(/\s+/g, ' ').match(/[^.!?…;:]+[.!?…;:]*["”’)\]]*\s*|.+$/g) || []) {
      let s = f.trim(); if (!s) continue;
      while (s.length > 240) { let k = s.lastIndexOf(',', 240); if (k < 80) k = s.lastIndexOf(' ', 240); if (k < 40) k = 240; out.push(s.slice(0, k + 1).trim()); s = s.slice(k + 1).trim(); }
      if (s) out.push(s);
    }
    return out;
  },
  /* frases do EPUB a partir de um ponto: guarda o texto e a posição (cfi) de cada uma */
  frasesEPUB(contents, desde) {
    const doc = contents.document; if (!doc || !doc.body) return [];
    const { txt, nos } = textoComNos(doc.body, true);
    let ini = 0;
    if (desde) { const k = nos.findIndex(x => x.no === desde.no); if (k >= 0) ini = nos[k].ini + Math.min(desde.off, nos[k].no.data.length); }
    const out = [];
    const re = /[^.!?…]+[.!?…]*["”’)\]]*\s*/g; re.lastIndex = ini;
    // volta para o começo da frase em que está o ponto
    let a = ini; while (a > 0 && !/[.!?…]\s/.test(txt.slice(a - 2, a))) a--;
    re.lastIndex = a;
    let m;
    while ((m = re.exec(txt))) {
      if (!m[0]) { re.lastIndex++; continue; }
      const bruto = m[0], s = bruto.trim(); if (!s) continue;
      const a0 = m.index + (bruto.length - bruto.trimStart().length), b0 = a0 + s.length;
      for (const parte of this.dividir(s)) {
        const k = txt.indexOf(parte, a0);
        const rg = k >= 0 ? faixaNoTexto(doc, nos, k, k + parte.length) : null;
        let cfi = null; try { if (rg) cfi = contents.cfiFromRange(rg); } catch (e) {}
        out.push({ texto: parte, cfi });
      }
      if (b0 >= txt.length) break;
    }
    return out;
  },
  async iniciar() {
    if (!('speechSynthesis' in window)) { aviso('Este aparelho não tem leitura em voz alta.'); return; }
    if (!this.vozes().length) { await new Promise(ok => { speechSynthesis.onvoiceschanged = ok; setTimeout(ok, 1500); }); }
    this.parar(true);
    this.ativa = true; this.pausada = false; this.rodada++;
    $('#voz').hidden = false; this.montarControles();
    document.body.classList.add('com-voz');
    await this.prepararDaqui();
    this.falar();
  },
  async prepararDaqui() {
    this.frases = []; this.i = 0;
    if (pdf) {
      this.pagina = paginaAtualPDF();
      const t = await textoPaginaPDF(this.pagina);
      this.frases = this.dividir(t).map(texto => ({ texto }));
    } else if (epub) {
      const l = epub.rend.currentLocation(); if (!l || !l.start) return;
      const c = epub.rend.getContents().find(x => x.sectionIndex === l.start.index) || epub.rend.getContents()[0];
      let desde = null;
      try { const rg = epub.rend.getRange(l.start.cfi); if (rg && rg.startContainer.nodeType === 3) desde = { no: rg.startContainer, off: rg.startOffset }; else if (rg) { const w = c.document.createTreeWalker(rg.startContainer, NodeFilter.SHOW_TEXT); const n = w.nextNode(); if (n) desde = { no: n, off: 0 }; } } catch (e) {}
      this.secao = l.start.index;
      this.frases = c ? this.frasesEPUB(c, desde) : [];
    }
  },
  async seguinte() {
    // acabou a página (PDF) ou o capítulo (EPUB): passa para o próximo
    if (pdf) {
      if (this.pagina >= pdf.doc.numPages) { this.parar(); aviso('Fim do arquivo'); return false; }
      this.pagina++; irPaginaPDF(this.pagina, true);
      const t = await textoPaginaPDF(this.pagina);
      this.frases = this.dividir(t).map(texto => ({ texto })); this.i = 0;
      return true;
    }
    if (epub) {
      const prox = epub.book.spine.get(this.secao + 1);
      if (!prox) { this.parar(); aviso('Fim do livro'); return false; }
      await epub.rend.display(prox.href);
      await esperaMs(150);
      const c = epub.rend.getContents().find(x => x.sectionIndex === prox.index) || epub.rend.getContents()[0];
      this.secao = prox.index; this.frases = c ? this.frasesEPUB(c, null) : []; this.i = 0;
      return true;
    }
    return false;
  },
  async falar() {
    if (!this.ativa || this.pausada) return;
    const rodada = this.rodada;
    while (this.i >= this.frases.length) {
      if (!(await this.seguinte()) || rodada !== this.rodada) return;
    }
    const f = this.frases[this.i];
    await this.mostrar(f);
    if (rodada !== this.rodada || this.pausada) return;
    const u = new SpeechSynthesisUtterance(f.texto);
    const v = this.escolhida(); if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = this.velocidade();
    u.onend = () => { if (rodada !== this.rodada || this.pausada) return; this.i++; est.atividade(); this.falar(); };
    u.onerror = e => { if (rodada !== this.rodada || e.error === 'interrupted' || e.error === 'canceled') return; this.i++; setTimeout(() => this.falar(), 50); };
    speechSynthesis.speak(u);
  },
  async mostrar(f) {
    if (!epub || !f.cfi) return;
    try {
      if (this.anot) { epub.rend.annotations.remove(this.anot, 'underline'); this.anot = null; }
      const l = epub.rend.currentLocation();
      if (l && l.end && !l.atEnd && cfiCmp(f.cfi, l.end.cfi) > 0) await epub.rend.display(f.cfi);
      epub.rend.annotations.underline(f.cfi, {}, null, 'mrb-voz', { fill: '#4696f0', 'fill-opacity': '0.16', stroke: '#4696f0', 'stroke-opacity': '0.7' });
      this.anot = f.cfi;
    } catch (e) {}
  },
  alternarPausa() {
    if (!this.ativa) return;
    this.pausada = !this.pausada; this.rodada++;
    if (this.pausada) speechSynthesis.cancel(); else this.falar();
    this.botao();
  },
  parar(semEsconder) {
    this.rodada++;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (this.anot && epub) { try { epub.rend.annotations.remove(this.anot, 'underline'); } catch (e) {} }
    this.anot = null; this.ativa = false; this.pausada = false; this.frases = [];
    if (!semEsconder) { $('#voz').hidden = true; document.body.classList.remove('com-voz'); }
  },
  falarTrecho(t) {
    if (!('speechSynthesis' in window)) return;
    this.parar(); speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t); const v = this.escolhida(); if (v) { u.voice = v; u.lang = v.lang; } u.rate = this.velocidade();
    speechSynthesis.speak(u);
  }
};
$('#voz-tocar').onclick = () => voz.alternarPausa();
$('#voz-parar').onclick = () => voz.parar();
$('#voz-vel').addEventListener('input', e => {
  dados.prefs.voz = Object.assign({}, dados.prefs.voz, { vel: +e.target.value }); gravar();
  $('#voz-vel-txt').textContent = (+e.target.value).toFixed(1).replace('.', ',') + '×';
});
$('#voz-vel').addEventListener('change', () => { if (voz.ativa && !voz.pausada) { voz.rodada++; speechSynthesis.cancel(); voz.falar(); } });
$('#voz-sel').addEventListener('change', e => {
  dados.prefs.voz = Object.assign({}, dados.prefs.voz, { nome: e.target.value }); gravar(); e.target.blur();
  if (voz.ativa && !voz.pausada) { voz.rodada++; speechSynthesis.cancel(); voz.falar(); }
});

/* ================= layout do texto (EPUB, Word e textos) ================= */
function popLayout(abrir) {
  const p = $('#pop-layout'), b = $('#bt-layout');
  if (abrir === undefined) abrir = p.hidden;
  if (abrir && !epub) return;
  p.hidden = !abrir; b.setAttribute('aria-expanded', String(abrir)); b.classList.toggle('ativo', abrir);
  if (!abrir) return;
  marcarLayout();
  if (!ehMovel()) {
    const r = b.getBoundingClientRect(), w = p.offsetWidth;
    p.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px'; p.style.top = (r.bottom + 6) + 'px';
  } else { p.style.left = ''; p.style.top = ''; }
}
function marcarLayout() {
  const l = layoutAtual(), vals = { margem: String(l.margem), linha: String(l.linha), alinhar: l.alinhar, rolagem: dados.prefs.rolagem ? '1' : '0' };
  document.querySelectorAll('#pop-layout .segm').forEach(g => g.querySelectorAll('button').forEach(b => { const on = b.dataset.v === vals[g.dataset.chave]; b.classList.toggle('ativo', on); b.setAttribute('aria-pressed', String(on)); }));
}
function mudarLayout(chave, v) {
  if (chave === 'rolagem') {
    const ligar = v === '1';
    if (!!dados.prefs.rolagem === ligar) return;
    dados.prefs.rolagem = ligar ? 1 : 0; gravar(); marcarLayout();
    recarregarEPUB().then(() => aviso(ligar ? 'Agora é só rolar o texto' : 'De volta a virar páginas'));
    return;
  }
  const l = Object.assign({}, dados.prefs.layout || {});
  l[chave] = chave === 'alinhar' ? v : +v;
  dados.prefs.layout = l; gravar(); marcarLayout();
  aplicarLayoutEPUB();
}
document.querySelectorAll('#pop-layout .segm').forEach(g => g.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) mudarLayout(g.dataset.chave, b.dataset.v); }));
$('#bt-layout').onclick = () => popLayout();

/* ================= tempo de leitura e estatísticas ================= */
const est = {
  t: null, ultimoTick: 0, ultimaAtividade: 0, ultimaPagina: null, ultimaTroca: 0,
  iniciar() {
    this.parar();
    this.ultimoTick = Date.now(); this.ultimaAtividade = Date.now(); this.ultimaPagina = null; this.ultimaTroca = Date.now();
    this.t = setInterval(() => this.tique(), 15000);
  },
  parar() { if (this.t) { this.tique(); clearInterval(this.t); this.t = null; } },
  atividade() { this.ultimaAtividade = Date.now(); },
  dia() {
    const e = dados.prefs.estat && typeof dados.prefs.estat === 'object' ? dados.prefs.estat : (dados.prefs.estat = {});
    e.dias = e.dias && typeof e.dias === 'object' ? e.dias : {};
    const h = hojeISO();
    if (!e.dias[h]) {
      e.dias[h] = { seg: 0, pags: 0 };
      const ks = Object.keys(e.dias).sort(); while (ks.length > 400) delete e.dias[ks.shift()];   // guarda pouco mais de um ano
    }
    return e.dias[h];
  },
  tique() {
    const agora = Date.now(), dt = Math.min(agora - this.ultimoTick, 30000) / 1000;
    this.ultimoTick = agora;
    if (!reg || document.visibilityState !== 'visible') return;
    // conta só se houve atividade nos últimos 3 minutos (ou se a voz está lendo)
    if (agora - this.ultimaAtividade > 180000 && !voz.ativa) return;
    const ap = aparelhoId();
    reg.tempo = reg.tempo || {}; reg.tempo[ap] = Math.round((reg.tempo[ap] || 0) + dt);
    this.dia().seg += dt;
    gravar();
  },
  pagina(n) {
    const agora = Date.now();
    this.ultimaAtividade = agora;
    if (this.ultimaPagina != null && n > this.ultimaPagina && n - this.ultimaPagina <= 3) {
      this.dia().pags += n - this.ultimaPagina;
      const s = (agora - this.ultimaTroca) / 1000 / (n - this.ultimaPagina);
      if (s > 4 && s < 900) {   // velocidade de leitura (média que se adapta)
        const v = dados.prefs.vel && typeof dados.prefs.vel === 'object' ? dados.prefs.vel : (dados.prefs.vel = {});
        const k = pdf ? 'pdf' : 'epub';
        v[k] = v[k] ? v[k] * 0.85 + s * 0.15 : s;
      }
    }
    this.ultimaPagina = n; this.ultimaTroca = agora;
  }
};
['pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(t => document.addEventListener(t, () => est.atividade(), { passive: true, capture: true }));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') est.tique(); else est.ultimoTick = Date.now(); });
function segPorPagina() { const v = dados.prefs.vel || {}; return pdf ? (v.pdf || 100) : (v.epub || 55); }
/* capítulos do PDF (pelo sumário): página onde cada um começa */
async function capitulosPDF() {
  const meu = pdf; if (!meu) return;
  meu.capPaginas = [];
  const out = await meu.doc.getOutline().catch(() => null);
  if (!out || pdf !== meu) return;
  const pags = new Set();
  const andar = async (itens, nivel) => {
    for (const it of itens) {
      try { let d = it.dest; if (typeof d === 'string') d = await meu.doc.getDestination(d); if (Array.isArray(d) && d[0]) pags.add((typeof d[0] === 'object' ? await meu.doc.getPageIndex(d[0]) : d[0]) + 1); } catch (e) {}
      if (nivel < 2 && it.items && it.items.length) await andar(it.items, nivel + 1);
    }
  };
  await andar(out, 1);
  if (pdf === meu) { meu.capPaginas = [...pags].sort((a, b) => a - b); tempoRestante(paginaAtualPDF()); }
}
function tempoRestante(pag, loc) {
  const caixa = $('#rod-resta');
  if (!reg || !pag) { caixa.hidden = true; return; }
  const sp = segPorPagina();
  let tot = 0, fimCap = 0;
  if (pdf) {
    tot = pdf.doc.numPages;
    fimCap = ((pdf.capPaginas || []).find(p => p > pag) || tot + 1) - 1;
  } else if (epub && epub.locaisProntos) {
    tot = epub.book.locations.length();
    if (!epub.locEspinha) {
      try { epub.locEspinha = epub.book.locations._locations.map(c => new ePub.CFI(c).spinePos); } catch (e) { epub.locEspinha = []; }
    }
    const l = loc || epub.rend.currentLocation();
    const idx = l && l.start ? l.start.index : 0;
    const prox = (epub.capitulos || []).find(c => c.indice > idx);
    if (prox && epub.locEspinha.length) { const k = epub.locEspinha.findIndex(s => s >= prox.indice); fimCap = k > 0 ? k : tot; } else fimCap = tot;
  } else { caixa.hidden = true; return; }
  const faltaCap = Math.max(0, fimCap - pag + (pdf ? 1 : 0)), faltaTot = Math.max(0, tot - pag + (pdf ? 1 : 0));
  const txtCap = faltaCap > 0 && fimCap < tot ? duracao(faltaCap * sp, true) + ' no capítulo' : '';
  const txt = [txtCap, duracao(faltaTot * sp, true) + (pdf ? ' no arquivo' : ' no livro')].filter(Boolean).join(' · ');
  if (pdf) { caixa.textContent = 'faltam ~' + txt; caixa.hidden = reg.lido || faltaTot === 0 || dados.prefs.semTempo; caixa.title = 'Estimativa pelo seu ritmo de leitura'; }
  else {
    caixa.hidden = true;
    const rp = $('#rod-pct');
    if (!dados.prefs.semTempo && faltaTot > 0 && rp.textContent && !rp.querySelector('.resta')) { const s = document.createElement('span'); s.className = 'resta'; s.textContent = 'faltam ~' + txt + ' · '; rp.prepend(s); }
  }
}
function telaEstatisticas() {
  est.tique();
  const corpo = abrirTela('Estatísticas de leitura');
  const dias = (dados.prefs.estat && dados.prefs.estat.dias) || {};
  const hoje = new Date();
  const ultimos = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(hoje); d.setDate(d.getDate() - i); const k = hojeISO(d), x = dias[k] || {}; ultimos.push({ k, d, seg: Math.max(0, +x.seg || 0), pags: Math.max(0, Math.round(+x.pags || 0)) }); }
  const sete = ultimos.slice(-7), soma = (l, c) => l.reduce((s, x) => s + (x[c] || 0), 0);
  let seq = 0; for (let i = ultimos.length - 1; i >= 0; i--) { if (ultimos[i].seg >= 60) seq++; else if (i === ultimos.length - 1) continue; else break; }
  const max = Math.max(60, ...ultimos.map(x => x.seg));
  const cartoes = [
    ['Hoje', duracao(ultimos[29].seg), ultimos[29].pags + ' páginas'],
    ['Últimos 7 dias', duracao(soma(sete, 'seg')), soma(sete, 'pags') + ' páginas'],
    ['Últimos 30 dias', duracao(soma(ultimos, 'seg')), 'média de ' + duracao(soma(ultimos, 'seg') / 30) + ' por dia'],
    ['Dias seguidos lendo', String(seq), seq === 1 ? 'dia' : 'dias']
  ];
  const v = dados.prefs.vel || {};
  let html = '<div class="est-cartoes">' + cartoes.map(c => `<div class="est-cartao"><span>${esc(c[0])}</span><b>${esc(c[1])}</b><small>${esc(c[2])}</small></div>`).join('') + '</div>';
  html += '<h3 class="est-tit">Tempo por dia (últimos 30 dias)</h3><div class="est-barras" role="img" aria-label="Minutos lidos por dia">' +
    ultimos.map(x => `<div class="est-dia${x.k === hojeISO() ? ' hoje' : ''}" title="${esc(x.d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }))}: ${esc(duracao(x.seg))}, ${Math.round(+x.pags || 0)} pág."><i style="height:${Math.round((+x.seg || 0) / max * 100)}%"></i><span>${x.d.getDate()}</span></div>`).join('') + '</div>';
  const livros = Object.values(dados.livros).filter(r => !r.apagado && r.tempo).map(r => [r, Object.values(r.tempo).reduce((s, n) => s + n, 0)]).filter(x => x[1] >= 60).sort((a, b) => b[1] - a[1]).slice(0, 12);
  html += '<h3 class="est-tit">Livros e artigos com mais tempo de leitura</h3>';
  html += livros.length ? '<div class="est-livros">' + livros.map(([r, s]) => `<div class="est-livro"><span class="t">${esc((r.ficha && r.ficha.titulo) || semExt(r.nome))}</span><span class="p"><i style="width:${Math.round((r.lido ? 1 : r.progresso || 0) * 100)}%"></i></span><b>${esc(duracao(s))}</b></div>`).join('') + '</div>' : '<p class="vazio">Ainda sem tempo registrado. O tempo conta enquanto você lê (pausa sozinho depois de 3 minutos parado).</p>';
  const ritmo = [];
  if (v.epub) ritmo.push('EPUB e Word: ~' + Math.round(3600 / v.epub) + ' páginas por hora');
  if (v.pdf) ritmo.push('PDF: ~' + Math.round(3600 / v.pdf) + ' páginas por hora');
  html += '<p class="est-nota">' + (ritmo.length ? 'Seu ritmo: ' + esc(ritmo.join(' · ')) + '. ' : '') + 'Os dias e o ritmo ficam neste aparelho; o tempo de cada livro soma todos os seus aparelhos conectados à nuvem.</p>';
  corpo.innerHTML = html;
}
$('#bt-estatisticas').onclick = telaEstatisticas;

/* ================= backup ================= */
async function fazerBackup() {
  const copia = { formato: 'mrb-backup', versao: 1, criado: new Date().toISOString(), app: (window.MRB_CONFIG && MRB_CONFIG.versao) || '',
    dados: { versao: 4, livros: dados.livros, pastas: dados.pastas, caminhos: API.web ? {} : dados.caminhos, prefs: dados.prefs } };
  await salvarTexto('Mr. B Reader - backup ' + hojeISO() + '.json', JSON.stringify(copia), 'json', 'Backup salvo');
}
async function restaurarBackup() {
  const r = await API.abrirBackup().catch(() => null);
  if (!r) return;
  if (r.erro) { aviso(r.erro, 4000); return; }
  let j;
  try { j = JSON.parse(r.texto); } catch (e) { aviso('Este arquivo não é um backup do Mr. B Reader.', 4000); return; }
  if (!j || j.formato !== 'mrb-backup' || !j.dados || typeof j.dados !== 'object') { aviso('Este arquivo não é um backup do Mr. B Reader.', 4000); return; }
  const b = validarDadosV4(j.dados);
  const nLivros = Object.keys(b.livros).length;
  const ok = await dialogo({ titulo: 'Restaurar o backup?', texto: `O backup tem ${nLivros} ${nLivros === 1 ? 'livro' : 'livros'} com marcações, notas e posições. Ele é juntado com a biblioteca atual: nada daqui é apagado, e quando o mesmo livro está nos dois vale o que foi mexido por último. Os arquivos dos livros não ficam no backup.`, ok: 'Restaurar' });
  if (!ok) return;
  let novos = 0;
  for (const [id, l] of Object.entries(b.livros)) {
    const loc = dados.livros[id];
    if (!loc) { dados.livros[id] = l; novos++; continue; }
    const m = mesclarLivro(limparLivro(loc, id), l);
    for (const k of ['lido', 'semCapa', 'etiquetas', 'ficha', 'marcadores', 'marcadoresApagados', 'tempo']) if (!(k in m)) delete loc[k];
    Object.assign(loc, m);
  }
  for (const [id, p] of Object.entries(b.pastas)) { const a = dados.pastas[id]; if (!a || (p.alt || 0) > (a.alt || 0)) dados.pastas[id] = p; }
  if (!API.web) for (const [id, c] of Object.entries(b.caminhos)) if (!dados.caminhos[id]) dados.caminhos[id] = c;
  // estatísticas de dias: junta (vale o maior de cada dia)
  const ed = b.prefs && b.prefs.estat && b.prefs.estat.dias;
  if (ed && typeof ed === 'object') { const d = est.dia() && dados.prefs.estat.dias; for (const [k, x] of Object.entries(ed)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && x) { const a = d[k] || { seg: 0, pags: 0 }; d[k] = { seg: Math.max(a.seg || 0, +x.seg || 0), pags: Math.max(a.pags || 0, +x.pags || 0) }; } }
  sujo(); await gravar(true);
  mostrarBiblioteca();
  aviso(`Backup restaurado: ${nLivros} ${nLivros === 1 ? 'livro' : 'livros'} (${novos} ${novos === 1 ? 'novo' : 'novos'}).`, 4500);
}

/* ================= atualização automática (programa de Windows) ================= */
const atualiza = {
  info: null,
  async verificar(manual) {
    if (!API.atualizacao) return;
    if (manual) aviso('Procurando atualização…');
    let r = null;
    try { r = await API.atualizacao.verificar(); } catch (e) {}
    if (!r || r.erro) { if (manual) aviso(r && r.erro ? 'Não consegui procurar: ' + r.erro : 'Não consegui procurar atualização agora.', 4500); return; }
    if (!r.nova) { if (manual) aviso('Você já está na versão mais recente (' + r.atual + ').'); return; }
    this.info = r;
    if (!manual && dados.prefs.ignorarVersao === r.versao) return;
    this.mostrar();
  },
  mostrar() {
    const r = this.info, box = $('#atualizacao');
    box.replaceChildren();
    const t = document.createElement('div'); t.className = 'at-txt';
    const b = document.createElement('b'); b.textContent = 'Versão ' + r.versao + ' disponível';
    const s = document.createElement('span'); s.textContent = r.compativel ? ' (' + (r.tamanho / 1048576).toFixed(1).replace('.', ',') + ' MB)' : ' — precisa do instalador completo';
    t.append(b, s);
    const ver = document.createElement('button'); ver.className = 'bt mini'; ver.textContent = 'O que mudou';
    ver.onclick = () => dialogo({ titulo: 'Novidades da ' + r.versao, texto: (r.novidades || []).map(x => '• ' + x).join('\n') || 'Melhorias e correções.', semOk: true, cancelar: 'Fechar' });
    const ok = document.createElement('button'); ok.className = 'bt mini prim';
    ok.textContent = r.compativel ? 'Atualizar agora' : 'Abrir a página de download';
    ok.onclick = () => (r.compativel ? this.instalar() : abrirExterno(r.pagina || 'https://mrbprojetos.github.io/'));
    const depois = document.createElement('button'); depois.className = 'bt mini'; depois.textContent = 'Depois';
    depois.onclick = () => { box.hidden = true; dados.prefs.ignorarVersao = r.versao; gravar(); };
    box.append(t, ver, ok, depois);
    box.hidden = false;
  },
  async instalar() {
    const box = $('#atualizacao');
    box.replaceChildren(Object.assign(document.createElement('div'), { className: 'at-txt', textContent: 'Baixando a atualização…' }));
    await gravar(true);
    let r = null;
    try { r = await API.atualizacao.instalar(); } catch (e) { r = { erro: String(e && e.message || e) }; }
    if (!r || r.erro) { box.hidden = true; aviso('A atualização não foi instalada: ' + ((r && r.erro) || 'erro desconhecido'), 6000); return; }
    box.firstChild.textContent = 'Instalando… o Mr. B Reader vai fechar e abrir de novo sozinho.';
  }
};

/* menu ⋯ da biblioteca: backup e atualização */
$('#bt-bib-mais').onclick = () => {
  const itens = [{ secao: 'Backup' },
    { rotulo: 'Fazer backup (marcações, notas, posições)…', acao: fazerBackup },
    { rotulo: 'Restaurar um backup…', acao: restaurarBackup }];
  if (API.atualizacao) {
    itens.push('-', { secao: 'Atualização' },
      { rotulo: 'Procurar atualização agora', acao: () => atualiza.verificar(true) },
      { rotulo: 'Procurar sozinho ao abrir o programa', ativo: dados.prefs.atualizarAuto !== 0, acao: () => { dados.prefs.atualizarAuto = dados.prefs.atualizarAuto === 0 ? 1 : 0; gravar(); } });
  }
  itens.push('-', { rotulo: dados.prefs.semTempo ? 'Mostrar o tempo que falta na leitura' : 'Esconder o tempo que falta na leitura', acao: () => { dados.prefs.semTempo = dados.prefs.semTempo ? 0 : 1; gravar(); } });
  abrirMenu($('#bt-bib-mais'), itens);
};
setTimeout(() => { if (API.atualizacao && dados.prefs.atualizarAuto !== 0) atualiza.verificar(false); }, 25000);

/* acha o capítulo (seção da espinha) para onde um item do sumário aponta.
   Muitos livros têm o sumário numa subpasta e escrevem "../Text/cap01.xhtml", "Text%20/cap 01.xhtml" etc.:
   o epub.js só reconhece o caminho exato, então aqui também se compara pelo fim do caminho e pelo nome do arquivo. */
function secaoDoHref(book, href) {
  const h = String(href || '').split('#')[0];
  if (!book || !h) return null;
  try { const s = book.spine.get(h); if (s) return s; } catch (e) {}
  const limpa = x => { let t = String(x || ''); try { t = decodeURIComponent(t); } catch (e) {} return t.replace(/\\/g, '/').replace(/^(\.\.?\/)+/, '').replace(/^\/+/, '').toLowerCase(); };
  const alvo = limpa(h), nome = alvo.split('/').pop();
  const itens = book.spine.spineItems || [];
  let s = itens.find(it => { const a = limpa(it.href); return a === alvo || a.endsWith('/' + alvo) || alvo.endsWith('/' + a); });
  if (!s) { const mesmos = itens.filter(it => limpa(it.href).split('/').pop() === nome); if (mesmos.length === 1) s = mesmos[0]; }
  return s || null;
}
// endereço que o epub.js entende para ir até o item (mantém a âncora "#...")
function destinoDoHref(book, href) {
  const sec = secaoDoHref(book, href), ancora = String(href || '').includes('#') ? '#' + String(href).split('#').slice(1).join('#') : '';
  return sec ? sec.href + ancora : href;
}
/* ================= capítulos: onde estou, sumário rápido e quanto falta do capítulo =================
   Um sumário só para EPUB e PDF: itens { rotulo, nivel, indice (EPUB: posição na espinha) | pagina (PDF), ir() }.
   - botão na barra de cima com o nome do capítulo e quanto falta dele (clique = sumário rápido; tecla S)
   - rodapé do EPUB: "Capítulo · faltam 40% do capítulo"
   - marquinhas dos capítulos na barra de andamento
   - pular pelo sumário guarda o "voltar" (Alt+←), como os links */
const sumario = { itens: [], tipo: null, atual: -1, marcas: '' };
const normalizarBusca = t => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
function sumarioDefinir(itens, tipo) {
  sumario.itens = itens || []; sumario.tipo = tipo; sumario.atual = -1; sumario.marcas = ''; sumario.comPaginas = !!pdf;
  desenharSumarioPainel();
  $('#bt-capitulo').hidden = !sumario.itens.length;
  if (!sumario.itens.length) { $('#cap-nome').textContent = ''; $('#cap-falta').textContent = ''; $('#progresso .trilho').querySelectorAll('.marca-cap').forEach(x => x.remove()); }
  else atualizarCapitulo();
}
function sumarioDoEPUB(toc) {
  const meu = epub; if (!meu) return;
  const itens = [];
  const andar = (lista, nivel) => (lista || []).forEach(it => {
    let indice = null;
    const sec = secaoDoHref(meu.book, it.href); if (sec) indice = sec.index;
    const rotulo = (it.label || '').replace(/\s+/g, ' ').trim();
    const destino = destinoDoHref(meu.book, it.href);
    if (rotulo) itens.push({ rotulo, nivel, indice, href: it.href, ir: () => meu.rend.display(destino) });
    if (it.subitems && it.subitems.length) andar(it.subitems, nivel + 1);
  });
  andar(toc, 1);
  sumarioDefinir(itens, 'epub');
}
async function sumarioDoPDF(meu, out) {
  if (!out || !out.length) { sumarioDefinir([], 'pdf'); return; }
  const itens = [];
  const andar = async (lista, nivel) => {
    for (const it of lista) {
      let pagina = null;
      try { let d = it.dest; if (typeof d === 'string') d = await meu.doc.getDestination(d); if (Array.isArray(d) && d[0] != null) pagina = (typeof d[0] === 'object' ? await meu.doc.getPageIndex(d[0]) : d[0]) + 1; } catch (e) {}
      const rotulo = String(it.title || '').replace(/\s+/g, ' ').trim();
      if (rotulo) itens.push({ rotulo, nivel, pagina, ir: () => { if (pagina) irPaginaPDF(pagina, true); else seguirDestinoPDF(it.dest); } });
      if (it.items && it.items.length && nivel < 4) await andar(it.items, nivel + 1);
      if (pdf !== meu) return;
    }
  };
  await andar(out, 1);
  if (pdf === meu) sumarioDefinir(itens, 'pdf');
}
// página (1, 2, 3…) onde cada item começa: PDF = página; EPUB = posição calculada do livro (quando já estiver pronta)
function locEspinha() {
  if (!epub || !epub.locaisProntos) return null;
  if (!epub.locEspinha || !epub.locEspinha.length) { try { epub.locEspinha = epub.book.locations._locations.map(c => new ePub.CFI(c).spinePos); } catch (e) { epub.locEspinha = []; } }
  return epub.locEspinha;
}
function paginaDoItem(it) {
  if (it.pagina) return it.pagina;
  if (it.pagExata) return it.pagExata;
  if (it.indice == null) return null;
  const le = locEspinha(); if (!le || !le.length) return null;
  const k = le.findIndex(s => s >= it.indice);
  return k < 0 ? null : k + 1;
}
function totalPaginas() { return pdf ? pdf.doc.numPages : (epub && epub.locaisProntos ? epub.book.locations.length() : 0); }
// qual item do sumário está na tela agora
function itemAtual(pag, loc) {
  const its = sumario.itens; if (!its.length) return -1;
  let r = -1;
  if (sumario.tipo === 'pdf') { for (let i = 0; i < its.length; i++) if (its[i].pagina && its[i].pagina <= pag && (r < 0 || its[i].pagina >= its[r].pagina)) r = i; return r; }
  const l = loc || (epub && epub.rend.currentLocation());
  // com as páginas calculadas: o último capítulo que começa até a página atual
  if (epub && epub.locaisProntos && pag) {
    let rp = -1, mp = 0;
    for (let i = 0; i < its.length; i++) { const p = paginaDoItem(its[i]); if (p && p <= pag && p > mp) { rp = i; mp = p; } }
    if (rp >= 0) return rp;
  }
  const idx = l && l.start ? l.start.index : null; if (idx == null) return -1;
  // o último item que começa até aqui; se vários começam no mesmo arquivo, vale o primeiro deles
  let melhor = -1;
  for (let i = 0; i < its.length; i++) if (its[i].indice != null && its[i].indice <= idx && (melhor < 0 || its[i].indice > its[melhor].indice)) melhor = i;
  return melhor;
}
// onde o capítulo atual termina: o próximo item que começa depois dele
function fimDoItem(i) {
  const its = sumario.itens, ini = paginaDoItem(its[i]), tot = totalPaginas();
  let fim = tot + 1;
  // termina no próximo item do mesmo nível ou de nível acima (uma subseção não encerra o capítulo)
  for (let j = 0; j < its.length; j++) { if (its[j].nivel > its[i].nivel) continue; const p = paginaDoItem(its[j]); if (p && ini && p > ini && p < fim) fim = p; }
  return { ini, fim };
}
function atualizarCapitulo(pag, loc) {
  if (!sumario.itens.length || !atual) return;
  if (!pag) pag = pdf ? paginaAtualPDF() : (+$('#in-pagina').value || 0);
  const i = itemAtual(pag, loc);
  sumario.atual = i;
  const it = sumario.itens[i];
  let falta = '';
  if (it && pag) {
    const { ini, fim } = fimDoItem(i);
    if (ini && fim > ini) {
      const resto = Math.max(0, fim - pag), pct = Math.round(100 * resto / (fim - ini));
      if (resto <= 1) falta = 'última página do capítulo';
      else if (pct >= 100) falta = `começo do capítulo · ${resto} pág.`;
      else falta = `faltam ${Math.max(1, pct)}% do capítulo · ${resto - 1} pág.`;
    }
  }
  // sumário só com números ("1", "2"…): no botão fica "Capítulo 1"
  const nomeCap = it ? (/^\d{1,4}$/.test(it.rotulo) ? 'Capítulo ' + it.rotulo : it.rotulo) : null;
  const algumLigado = sumario.itens.some(x => x.indice != null || x.pagina);
  $('#cap-nome').textContent = nomeCap || (algumLigado ? 'Início' : 'Capítulos');
  $('#cap-falta').textContent = falta;
  $('#bt-capitulo').title = (it ? nomeCap + (falta ? ' · ' + falta : '') + '\n' : '') + 'Capítulos: veja onde você está e pule para outro (S)';
  if (epub) { const rc = $('#rod-cap'); rc.textContent = it ? nomeCap : capituloEPUB(loc); if (falta) { const s = document.createElement('span'); s.className = 'cap-falta-rod'; s.textContent = ' · ' + falta; rc.appendChild(s); } }
  desenharMarcasCapitulos();
  // as páginas de cada capítulo só existem depois que o livro termina de ser medido
  if (epub && epub.locaisProntos && !sumario.comPaginas) { sumario.comPaginas = true; desenharSumarioPainel(); refinarSumarioEPUB(); }
  if (!$('#pop-sumario').hidden) marcarAtualNoPop();
  marcarAtualNoPainel();
}
// marquinhas no começo de cada capítulo de 1º nível, na barra de andamento
function desenharMarcasCapitulos() {
  const tot = totalPaginas(), trilho = $('#progresso .trilho');
  const nivelMax = nivelCapitulos();
  const pags = tot > 1 ? [...new Set(sumario.itens.filter(x => x.nivel <= nivelMax).map(paginaDoItem).filter(p => p && p > 1 && p <= tot))] : [];
  const chave = tot + ':' + pags.join(',');
  if (chave === sumario.marcas) return;
  sumario.marcas = chave;
  trilho.querySelectorAll('.marca-cap').forEach(x => x.remove());
  if (pags.length > 400) return;
  for (const p of pags) { const m = document.createElement('i'); m.className = 'marca-cap'; m.style.left = ((p - 1) / (tot - 1)) * 100 + '%'; trilho.appendChild(m); }
}
function irItemSumario(it) {
  if (!it) return;
  // guarda o ponto atual para o "Voltar" (Alt+←)
  if (pdf) historicoLinks.push({ tipo: 'pdf', pagina: paginaAtualPDF(), topo: $('#pdf-scroll').scrollTop, escala: pdf.escala });
  else if (epub) { const l = epub.rend.currentLocation(); if (l && l.start) historicoLinks.push({ tipo: 'epub', cfi: l.start.cfi, pag: $('#in-pagina').value || '' }); }
  if (historicoLinks.length > 50) historicoLinks.shift();
  atualizarVoltar();
  Promise.resolve(it.ir()).catch(() => {});
}
function linhaSumario(it, i, cls) {
  const b = document.createElement('button');
  b.className = cls + ' n' + Math.min(it.nivel, 3); b.dataset.i = i; b.setAttribute('role', 'listitem');
  const t = document.createElement('span'); t.className = 'si-txt'; t.textContent = it.rotulo; b.appendChild(t);
  const p = paginaDoItem(it); if (p) { const n = document.createElement('span'); n.className = 'si-pag'; n.textContent = p; b.appendChild(n); }
  b.addEventListener('click', () => { irItemSumario(it); if (cls === 'ps-item') popSumario(false); else if (ehMovel()) painel(false); });
  return b;
}
function desenharSumarioPainel() {
  const box = $('#lista-sumario'); box.replaceChildren();
  if (!sumario.itens.length) { if (atual) box.innerHTML = `<p class="vazio">${pdf ? 'Este PDF' : 'Este livro'} não tem sumário.</p>`; return; }
  const frag = document.createDocumentFragment();
  sumario.itens.forEach((it, i) => frag.appendChild(linhaSumario(it, i, 'sum-item')));
  box.appendChild(frag);
  marcarAtualNoPainel();
}
function marcarAtualNoPainel() {
  $('#lista-sumario').querySelectorAll('.sum-item').forEach(b => { const on = +b.dataset.i === sumario.atual; b.classList.toggle('atual', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
}
/* sumário rápido (janelinha do botão do capítulo) */
function popSumario(abrir) {
  const p = $('#pop-sumario'), b = $('#bt-capitulo');
  if (abrir === undefined) abrir = p.hidden;
  if (abrir && (!atual || !sumario.itens.length)) { if (abrir && atual) aviso(pdf ? 'Este PDF não tem sumário.' : 'Este livro não tem sumário.'); return; }
  p.hidden = !abrir; b.setAttribute('aria-expanded', String(abrir)); b.classList.toggle('ativo', abrir);
  if (!abrir) return;
  popLayout(false);
  $('#ps-filtro').value = '';
  desenharPop();
  if (!ehMovel()) {
    const r = b.getBoundingClientRect(), w = p.offsetWidth;
    p.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; p.style.top = (r.bottom + 6) + 'px';
  } else { p.style.left = ''; p.style.top = ''; }
  const at = $('#ps-lista .atual'); if (at) at.scrollIntoView({ block: 'center' });
  if (!ehMovel()) $('#ps-filtro').focus();
}
function desenharPop() {
  const filtro = normalizarBusca($('#ps-filtro').value.trim());
  const box = $('#ps-lista'); box.replaceChildren();
  const frag = document.createDocumentFragment();
  let n = 0;
  sumario.itens.forEach((it, i) => {
    if (filtro && !normalizarBusca(it.rotulo).includes(filtro)) return;
    frag.appendChild(linhaSumario(it, i, 'ps-item')); n++;
  });
  if (!n) { const v = document.createElement('p'); v.className = 'vazio'; v.textContent = 'Nenhum capítulo com esse nome.'; frag.appendChild(v); }
  box.appendChild(frag);
  marcarAtualNoPop();
}
function marcarAtualNoPop() {
  const at = sumario.atual, pAt = at >= 0 ? paginaDoItem(sumario.itens[at]) : null;
  $('#ps-lista').querySelectorAll('.ps-item').forEach(b => {
    const i = +b.dataset.i, on = i === at;
    b.classList.toggle('atual', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    const p = paginaDoItem(sumario.itens[i]);
    b.classList.toggle('lido', !on && at >= 0 && (p && pAt ? p < pAt : i < at));
  });
  const it = sumario.itens[at];
  $('#ps-onde').textContent = it ? 'Você está em: ' + (/^\d{1,4}$/.test(it.rotulo) ? 'Capítulo ' + it.rotulo : it.rotulo) + ($('#cap-falta').textContent ? ' · ' + $('#cap-falta').textContent : '') : '';
}
$('#bt-capitulo').onclick = () => popSumario();
$('#rod-cap').addEventListener('click', () => popSumario(true));
$('#ps-filtro').addEventListener('input', desenharPop);
$('#ps-filtro').addEventListener('keydown', e => {
  if (e.key === 'Enter') { const b = $('#ps-lista .ps-item'); if (b) b.click(); e.preventDefault(); }
  else if (e.key === 'ArrowDown') { const b = $('#ps-lista .atual') || $('#ps-lista .ps-item'); if (b) b.focus(); e.preventDefault(); }
  else if (e.key === 'Escape') { e.stopPropagation(); popSumario(false); $('#bt-capitulo').focus(); }
  e.stopPropagation();
});
$('#ps-lista').addEventListener('keydown', e => {
  const bs = [...$('#ps-lista').querySelectorAll('.ps-item')], k = bs.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' && k < bs.length - 1) { bs[k + 1].focus(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { if (k > 0) bs[k - 1].focus(); else $('#ps-filtro').focus(); e.preventDefault(); }
  else if (e.key === 'Escape') { popSumario(false); $('#bt-capitulo').focus(); }
  e.stopPropagation();
});

// livros divididos em partes: os "capítulos" são o 2º nível, se não forem demais
function nivelCapitulos() {
  const its = sumario.itens, n1 = its.filter(x => x.nivel === 1).length, n2 = its.filter(x => x.nivel === 2).length;
  return n2 && n1 + n2 <= 150 && n1 < 12 ? 2 : 1;
}

/* ---------------- pular de capítulo (Ctrl+→ / Ctrl+←, botões do sumário, deslizar no nome do capítulo) ---------------- */
function irCapitulo(dir) {
  if (!atual) return;
  if (!sumario.itens.length) { aviso(pdf ? 'Este PDF não tem sumário.' : 'Este livro não tem sumário.'); return; }
  const nv = nivelCapitulos();
  const caps = sumario.itens.filter(x => x.nivel <= nv);
  // posição atual e início de cada capítulo, na mesma medida (página; no EPUB sem páginas ainda, o arquivo do livro)
  const usarPag = pdf || (epub && epub.locaisProntos);
  let aqui, ini = it => (usarPag ? paginaDoItem(it) : it.indice);
  if (pdf) aqui = paginaAtualPDF();
  else if (usarPag) aqui = +$('#in-pagina').value || 1;
  else { const l = epub.rend.currentLocation(); aqui = l && l.start ? l.start.index : 0; }
  const lista = caps.map(it => ({ it, p: ini(it) })).filter(x => x.p != null).sort((a, b) => a.p - b.p);
  if (!lista.length) return;
  let alvo;
  if (dir > 0) alvo = lista.find(x => x.p > aqui);
  else {
    const antes = lista.filter(x => x.p <= aqui);
    const cur = antes[antes.length - 1];
    // no meio do capítulo: volta para o começo dele; já no começo: vai para o anterior
    alvo = cur && cur.p < aqui && !(usarPag && aqui - cur.p < 1) ? cur : antes[antes.length - 2];
    if (!alvo && !cur) alvo = null;
  }
  if (!alvo) { aviso(dir > 0 ? 'Este é o último capítulo.' : 'Este é o primeiro capítulo.'); return; }
  aviso(alvo.it.rotulo, 1400);
  Promise.resolve(alvo.it.ir()).catch(() => {});
}
$('#ps-ant').onclick = () => irCapitulo(-1);
$('#ps-prox').onclick = () => irCapitulo(1);
$('#ps-folhear').onclick = () => { popSumario(false); folhear(); };
// no celular: deslizar o dedo sobre o nome do capítulo (rodapé) troca de capítulo; tocar abre o sumário
(() => {
  const rc = $('#rod-cap'); let x0 = null, y0 = 0, deslizou = false;
  rc.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; deslizou = false; });
  rc.addEventListener('pointerup', e => {
    if (x0 == null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { deslizou = true; irCapitulo(dx < 0 ? 1 : -1); }
  });
  rc.addEventListener('click', e => { if (deslizou) { e.stopImmediatePropagation(); deslizou = false; } }, true);
})();

/* ---------------- folhear: o livro visto de cima, sem sair do lugar ----------------
   PDF: miniaturas das páginas. EPUB/Word/texto: o começo do texto de cada página.
   As páginas aparecem agrupadas por capítulo; clicar numa leva até ela (e o "Voltar" traz de volta). */
const folha = { obs: null, fila: [], rodando: 0, docs: new Map(), gen: 0 };
function folhear() {
  if (!atual) return;
  const tot = totalPaginas();
  if (!tot) { aviso('Ainda estou calculando as páginas do livro. Tente de novo em alguns segundos.'); return; }
  popSumario(false);
  const gen = ++folha.gen;
  const aqui = pdf ? paginaAtualPDF() : (+$('#in-pagina').value || 1);
  const nv = nivelCapitulos();
  const caps = sumario.itens.filter(x => x.nivel <= nv).map(it => ({ it, p: paginaDoItem(it) })).filter(x => x.p).sort((a, b) => a.p - b.p);
  // seletor de capítulo no topo (rola a grade até ele)
  const sel = document.createElement('select'); sel.className = 'sel'; sel.setAttribute('aria-label', 'Ir para o capítulo');
  sel.append(new Option('Ir para o capítulo…', ''), ...caps.map(c => new Option(c.it.rotulo + ' · pág. ' + c.p, String(c.p))));
  const ondeEstou = document.createElement('button'); ondeEstou.className = 'bt'; ondeEstou.textContent = 'Onde estou (pág. ' + aqui + ')';
  const corpo = abrirTela('Folhear · ' + semExt(atual.name), [sel, ondeEstou]);
  corpo.classList.add('folhear-corpo');
  const grade = document.createDocumentFragment();
  let ci = -1, bloco = null;
  const novoBloco = titulo => {
    const sec = document.createElement('section'); sec.className = 'fo-cap';
    if (titulo) { const h = document.createElement('h3'); h.textContent = titulo; sec.appendChild(h); }
    const g = document.createElement('div'); g.className = 'fo-grade'; sec.appendChild(g);
    grade.appendChild(sec); return g;
  };
  bloco = novoBloco(caps.length && caps[0].p > 1 ? 'Começo' : '');
  for (let n = 1; n <= tot; n++) {
    while (ci + 1 < caps.length && caps[ci + 1].p <= n) { ci++; if (caps[ci].p === n) bloco = novoBloco(caps[ci].it.rotulo); }
    const c = document.createElement('button');
    c.className = 'fo-pag' + (pdf ? ' fo-pdf' : '') + (n === aqui ? ' atual' : '');
    c.dataset.n = n; c.title = 'Ir para a página ' + n;
    c.innerHTML = '<span class="fo-mini"></span><span class="fo-num"></span>';
    c.lastChild.textContent = n === aqui ? n + ' · você está aqui' : n;
    if (pdf && pdf.tamanhos[n - 1]) c.firstChild.style.aspectRatio = pdf.tamanhos[n - 1][0] + ' / ' + pdf.tamanhos[n - 1][1];
    bloco.appendChild(c);
  }
  corpo.appendChild(grade);
  // desenha só o que aparece na tela
  if (folha.obs) folha.obs.disconnect();
  folha.fila = [];
  folha.obs = new IntersectionObserver(ents => {
    for (const en of ents) if (en.isIntersecting && !en.target.dataset.feito) { en.target.dataset.feito = '1'; folha.fila.push(en.target); }
    tocarFilaFolha(gen);
  }, { root: corpo, rootMargin: '400px 0px' });
  corpo.querySelectorAll('.fo-pag').forEach(c => folha.obs.observe(c));
  corpo.onclick = e => {
    const c = e.target.closest('.fo-pag'); if (!c) return;
    const n = +c.dataset.n;
    fecharTela();
    if (n === aqui) return;
    if (pdf) historicoLinks.push({ tipo: 'pdf', pagina: aqui, topo: $('#pdf-scroll').scrollTop, escala: pdf.escala });
    else { const l = epub.rend.currentLocation(); if (l && l.start) historicoLinks.push({ tipo: 'epub', cfi: l.start.cfi, pag: String(aqui) }); }
    if (historicoLinks.length > 50) historicoLinks.shift();
    atualizarVoltar();
    irPagina(n);
  };
  const centrar = n => { const c = corpo.querySelector(`.fo-pag[data-n="${n}"]`); if (c) c.scrollIntoView({ block: 'center' }); };
  sel.onchange = () => { if (sel.value) { const c = corpo.querySelector(`.fo-pag[data-n="${sel.value}"]`); if (c) c.closest('.fo-cap').scrollIntoView({ block: 'start' }); } };
  ondeEstou.onclick = () => centrar(aqui);
  requestAnimationFrame(() => centrar(aqui));
}
function tocarFilaFolha(gen) {
  while (folha.rodando < 3 && folha.fila.length) {
    const c = folha.fila.shift();
    if (!c.isConnected || gen !== folha.gen) continue;
    folha.rodando++;
    desenharFolha(c, +c.dataset.n).catch(() => {}).finally(() => { folha.rodando--; if (gen === folha.gen) tocarFilaFolha(gen); });
  }
}
async function desenharFolha(c, n) {
  const mini = c.firstChild;
  if (pdf) {
    const meu = pdf;
    const page = await meu.doc.getPage(n);
    if (pdf !== meu || !c.isConnected) return;
    const v1 = page.getViewport({ scale: 1 }), larg = 150 * Math.min(2, devicePixelRatio || 1);
    const vp = page.getViewport({ scale: larg / v1.width });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, background: '#ffffff' }).promise;
    if (c.isConnected) mini.replaceChildren(cv);
    return;
  }
  if (!epub || !epub.locaisProntos) return;
  const t = await textoDaPaginaEPUB(n);
  if (c.isConnected) mini.textContent = t || '…';
}
// o começo do texto de uma página do EPUB (posição calculada pelo epub.js)
async function textoDaPaginaEPUB(n) {
  const cfi = epub.book.locations._locations[n - 1]; if (!cfi) return '';
  const c = new ePub.CFI(cfi);
  const sec = epub.book.spine.get(c.spinePos); if (!sec) return '';
  let doc = folha.docs.get(sec.index);
  if (!doc) {
    // carrega uma cópia do capítulo só para ler o texto (não mexe no que está na tela)
    const html = await epub.book.load(sec.url);
    doc = typeof html === 'string' ? new DOMParser().parseFromString(html, 'application/xhtml+xml') : html;
    if (folha.docs.size > 30) folha.docs.clear();
    folha.docs.set(sec.index, doc);
  }
  let r = null; try { r = c.toRange(doc); } catch (e) {}
  const corpo = doc.body || doc.documentElement;
  const w = doc.createTreeWalker(corpo, NodeFilter.SHOW_TEXT);
  let txt = '', no = null, off = 0;
  if (r && r.startContainer) {
    if (r.startContainer.nodeType === 3) { no = r.startContainer; off = r.startOffset; }
    else { const el = r.startContainer.childNodes[r.startOffset] || r.startContainer; w.currentNode = el; no = el.nodeType === 3 ? el : w.nextNode(); }
  } else no = w.nextNode();
  if (no) { w.currentNode = no; txt = no.nodeValue.slice(off); }
  while (txt.length < 420) { const p = w.nextNode(); if (!p) break; if (p.parentNode && /^(script|style)$/i.test(p.parentNode.nodeName)) continue; txt += ' ' + p.nodeValue; }
  return txt.replace(/\s+/g, ' ').trim().slice(0, 400);
}


/* ---------------- dois livros lado a lado ----------------
   O segundo livro abre à direita só para leitura (sem marcações): serve para comparar tradução e original,
   acompanhar um livro de apoio etc. Pode acompanhar o principal pelo capítulo ou pela porcentagem. */
const lado = { aberto: false, id: null, tipo: null, book: null, rend: null, doc: null, toc: [], fonte: 100, gen: 0, obs: null };
function escolherLado() {
  if (!atual) return;
  if (innerWidth < 900) { aviso('A janela está estreita demais para dois livros.'); return; }
  const campo = document.createElement('input'); campo.type = 'search'; campo.className = 'tela-busca'; campo.placeholder = 'Procurar na biblioteca'; campo.setAttribute('aria-label', 'Procurar livro');
  const corpo = abrirTela('Abrir ao lado', [campo]);
  const livros = Object.values(dados.livros).filter(r => !r.apagado && r.id !== atual.id).sort((a, b) => (b.ultima || 0) - (a.ultima || 0));
  const lista = document.createElement('div'); lista.className = 'lado-lista'; corpo.appendChild(lista);
  const desenhar = () => {
    const q = normalizarBusca(campo.value.trim());
    lista.replaceChildren();
    const vis = livros.filter(r => !q || normalizarBusca(semExt(r.nome) + ' ' + ((r.ficha && r.ficha.autor) || '')).includes(q));
    if (!vis.length) { lista.innerHTML = '<p class="vazio">Nenhum livro encontrado. Abra o livro uma vez pela Biblioteca para ele aparecer aqui.</p>'; return; }
    for (const r of vis.slice(0, 300)) {
      const b = document.createElement('button'); b.className = 'lado-item';
      b.innerHTML = '<span class="li-tit"></span><span class="li-info"></span>';
      b.firstChild.textContent = semExt(r.nome);
      b.lastChild.textContent = String(r.tipo || '').toUpperCase() + (r.progresso ? ' · ' + Math.round(r.progresso * 100) + '% lido' : '') + (!dados.caminhos[r.id] ? ' · só na nuvem' : '');
      b.disabled = !dados.caminhos[r.id];
      b.onclick = () => { fecharTela(); abrirLado(r.id); };
      lista.appendChild(b);
    }
  };
  campo.oninput = desenhar; desenhar();
  setTimeout(() => campo.focus(), 50);
}
async function abrirLado(id) {
  const r = dados.livros[id], caminho = dados.caminhos[id];
  if (!r || !caminho) return;
  const gen = ++lado.gen;
  const f = await API.abrirCaminho(caminho).catch(() => null);
  if (gen !== lado.gen) return;
  if (!f || f.erro) { aviso('Não encontrei o arquivo desse livro.'); return; }
  limparLado();
  const tipo = tipoDe(f.name);
  lado.aberto = true; lado.id = id; lado.tipo = tipo === 'pdf' ? 'pdf' : 'epub';
  lado.fonte = dados.prefs.ladoFonte || 100;
  $('#lado').hidden = false; document.body.classList.add('com-lado');
  $('#lado-tit').textContent = semExt(f.name); $('#lado-tit').title = f.name;
  $('#lado-sync').value = dados.prefs.ladoSync || '';
  $('#lado-rod').textContent = 'Abrindo…';
  if (epub) try { epub.rend.resize(); } catch (e) {}
  try {
    if (lado.tipo === 'pdf') await abrirLadoPDF(f, gen);
    else {
      await usar('epub');
      const buf = tipo === 'epub' ? u8ParaBuffer(f.data) : (tipo === 'docx' || tipo === 'doc') ? await wordParaEPUB(tipo, f.data, semExt(f.name)) : await textoParaEPUB(tipo, f.data, semExt(f.name));
      if (gen !== lado.gen) return;
      await abrirLadoEPUB(buf, gen);
    }
  } catch (e) { console.error(e); if (gen === lado.gen) { aviso('Não consegui abrir esse livro ao lado.'); fecharLado(); } return; }
  if (gen === lado.gen) acompanharLado(true);
}
async function abrirLadoEPUB(buf, gen) {
  $('#lado-epub').hidden = false; $('#lado-pdf').hidden = true;
  const book = ePub(buf);
  const rend = book.renderTo('lado-epub', { width: '100%', height: '100%', flow: 'paginated', spread: 'none', allowScriptedContent: false });
  lado.book = book; lado.rend = rend;
  rend.themes.default({ 'img, svg, image': { 'max-width': '100% !important', 'max-height': '85vh !important' } });
  rend.hooks.content.register(c => { fonteNoDoc(c.document); temaNoDoc(c.document); layoutNoDoc(c.document); });
  rend.themes.fontSize(lado.fonte + '%');
  rend.on('relocated', l => rodapeLado(l));
  rend.on('keyup', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.key === 'ArrowRight' ? rend.next() : rend.prev(); } });
  lado.ro = new ResizeObserver(() => { clearTimeout(lado.tRes); lado.tRes = setTimeout(() => { if (lado.rend === rend) try { rend.resize(); } catch (e) {} }, 120); });
  lado.ro.observe($('#lado-epub'));
  const r = dados.livros[lado.id];
  await rend.display(r && r.pos && r.pos.cfi ? r.pos.cfi : undefined).catch(() => rend.display());
  if (gen !== lado.gen) return;
  const nav = await book.loaded.navigation.catch(() => null);
  const itens = [];
  const andar = (l, nivel) => (l || []).forEach(it => { const rot = (it.label || '').replace(/\s+/g, ' ').trim(); if (rot) itens.push({ rotulo: rot, nivel, href: it.href }); if (it.subitems) andar(it.subitems, nivel + 1); });
  andar(nav && nav.toc, 1);
  lado.toc = itens; preencherCapLado();
  book.ready.then(() => book.locations.generate(1300)).then(() => { if (lado.book === book) { lado.locais = true; const l = rend.currentLocation(); if (l && l.start) rodapeLado(l); } }).catch(() => {});
}
async function abrirLadoPDF(f, gen) {
  await usar('pdf');
  const doc = await abrirDocPDF(f.data.slice());
  if (gen !== lado.gen) { doc.destroy(); return; }
  lado.doc = doc;
  $('#lado-epub').hidden = true; const box = $('#lado-pdf'); box.hidden = false; box.replaceChildren();
  const p1 = await doc.getPage(1), v1 = p1.getViewport({ scale: 1 });
  for (let n = 1; n <= doc.numPages; n++) {
    const d = document.createElement('div'); d.className = 'lado-pag'; d.dataset.n = n;
    d.style.aspectRatio = v1.width + ' / ' + v1.height;
    box.appendChild(d);
  }
  lado.obs = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting && !en.target.dataset.feito) { en.target.dataset.feito = '1'; desenharPagLado(en.target, gen); } }), { root: box, rootMargin: '600px 0px' });
  box.querySelectorAll('.lado-pag').forEach(d => lado.obs.observe(d));
  box.onscroll = () => { clearTimeout(lado.tRol); lado.tRol = setTimeout(() => rodapeLado(), 120); };
  const out = await doc.getOutline().catch(() => null);
  const itens = [];
  const andar = async (l, nivel) => { for (const it of l || []) { let pg = null; try { let d = it.dest; if (typeof d === 'string') d = await doc.getDestination(d); if (Array.isArray(d)) pg = (typeof d[0] === 'object' ? await doc.getPageIndex(d[0]) : d[0]) + 1; } catch (e) {} const rot = String(it.title || '').replace(/\s+/g, ' ').trim(); if (rot && pg) itens.push({ rotulo: rot, nivel, pagina: pg }); if (it.items && nivel < 3) await andar(it.items, nivel + 1); } };
  await andar(out, 1);
  if (gen !== lado.gen) return;
  lado.toc = itens; preencherCapLado();
  const r = dados.livros[lado.id];
  if (r && r.pos && r.pos.pagina > 1) irPagLado(r.pos.pagina);
  rodapeLado();
}
async function desenharPagLado(d, gen) {
  const n = +d.dataset.n, page = await lado.doc.getPage(n);
  if (gen !== lado.gen || !d.isConnected) return;
  const v1 = page.getViewport({ scale: 1 }), k = Math.min(2, devicePixelRatio || 1);
  const vp = page.getViewport({ scale: d.clientWidth * k / v1.width });
  const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
  await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, background: '#ffffff' }).promise;
  if (d.isConnected) d.replaceChildren(cv);
}
function pagLadoPDF() {
  const box = $('#lado-pdf'), lim = box.scrollTop + box.clientHeight * 0.35;
  let n = 1; for (const d of box.children) { if (d.offsetTop <= lim) n = +d.dataset.n; else break; }
  return n;
}
function irPagLado(n) { const d = $('#lado-pdf').querySelector(`.lado-pag[data-n="${n}"]`); if (d) $('#lado-pdf').scrollTo({ top: d.offsetTop - 8 }); }
function preencherCapLado() {
  const s = $('#lado-cap'); s.replaceChildren(new Option(lado.toc.length ? 'Capítulos…' : 'Sem sumário', ''));
  lado.toc.forEach((it, i) => s.appendChild(new Option(' '.repeat(Math.min(2, it.nivel - 1)) + it.rotulo, String(i))));
  s.disabled = !lado.toc.length;
}
function capAtualLado() {
  if (!lado.toc.length) return -1;
  if (lado.tipo === 'pdf') { const n = pagLadoPDF(); let r = -1; lado.toc.forEach((it, i) => { if (it.pagina <= n) r = i; }); return r; }
  const l = lado.rend && lado.rend.currentLocation(); if (!l || !l.start) return -1;
  let r = -1;
  let ri = -1;
  lado.toc.forEach((it, i) => { const sec = secaoDoHref(lado.book, it.href); if (sec && sec.index <= l.start.index && (r < 0 || sec.index > ri)) { r = i; ri = sec.index; } });
  return r;
}
function rodapeLado(l) {
  if (!lado.aberto) return;
  let txt = '';
  if (lado.tipo === 'pdf') { const n = pagLadoPDF(); txt = `pág. ${n} de ${lado.doc.numPages}`; }
  else {
    l = l || (lado.rend && lado.rend.currentLocation());
    if (l && l.start && lado.locais) { const pct = lado.book.locations.percentageFromCfi(l.start.cfi); txt = `pág. ${lado.book.locations.locationFromCfi(l.start.cfi) + 1} de ${lado.book.locations.length()} · ${Math.round(pct * 100)}%`; }
  }
  const i = capAtualLado();
  $('#lado-rod').textContent = [i >= 0 ? lado.toc[i].rotulo : '', txt].filter(Boolean).join(' · ');
  if (document.activeElement !== $('#lado-cap')) $('#lado-cap').value = i >= 0 ? String(i) : '';
}
// o livro ao lado acompanha o principal (capítulo de mesmo número, ou mesma porcentagem)
function acompanharLado(forcar) {
  if (!lado.aberto || !reg) return;
  const modo = $('#lado-sync').value; if (!modo) return;
  if (modo === 'cap') {
    if (sumario.atual < 0 || !lado.toc.length) return;
    // posição do capítulo entre os itens do mesmo nível (capítulo 3 → capítulo 3)
    const it = sumario.itens[sumario.atual];
    const mesmos = sumario.itens.filter(x => x.nivel === it.nivel), k = mesmos.indexOf(it);
    const doLado = lado.toc.filter(x => x.nivel === it.nivel);
    const alvo = doLado[Math.min(k, doLado.length - 1)] || lado.toc[Math.min(sumario.atual, lado.toc.length - 1)];
    const chave = 'cap:' + lado.toc.indexOf(alvo);
    if (!forcar && lado.ultimaSync === chave) return;
    lado.ultimaSync = chave;
    irCapLado(lado.toc.indexOf(alvo));
  } else {
    const p = reg.progresso || 0, chave = 'pct:' + Math.round(p * 200);
    if (!forcar && lado.ultimaSync === chave) return;
    lado.ultimaSync = chave;
    if (lado.tipo === 'pdf') irPagLado(Math.round(p * (lado.doc.numPages - 1)) + 1);
    else if (lado.locais) { const cfi = lado.book.locations.cfiFromPercentage(p); if (cfi) lado.rend.display(cfi); }
  }
}
function irCapLado(i) {
  const it = lado.toc[i]; if (!it) return;
  if (lado.tipo === 'pdf') irPagLado(it.pagina); else lado.rend.display(destinoDoHref(lado.book, it.href)).catch(() => {});
}
function ladoTema() { if (lado.rend) lado.rend.getContents().forEach(c => temaNoDoc(c.document)); }
function limparLado() {
  if (lado.obs) { lado.obs.disconnect(); lado.obs = null; }
  if (lado.ro) { lado.ro.disconnect(); lado.ro = null; }
  if (lado.book) { try { lado.book.destroy(); } catch (e) {} }
  if (lado.doc) { try { lado.doc.destroy(); } catch (e) {} }
  Object.assign(lado, { book: null, rend: null, doc: null, toc: [], locais: false, ultimaSync: '' });
  $('#lado-epub').replaceChildren(); $('#lado-pdf').replaceChildren(); $('#lado-pdf').onscroll = null;
}
function fecharLado() {
  if (!lado.aberto) return;
  lado.gen++; limparLado(); lado.aberto = false; lado.id = null;
  $('#lado').hidden = true; document.body.classList.remove('com-lado');
  if (epub) setTimeout(() => { try { epub.rend.resize(); } catch (e) {} }, 50);
}
$('#lado-fechar').onclick = fecharLado;
$('#lado-trocar').onclick = escolherLado;
$('#lado-prox').onclick = () => { if (lado.tipo === 'pdf') irPagLado(pagLadoPDF() + 1); else if (lado.rend) lado.rend.next(); };
$('#lado-ant').onclick = () => { if (lado.tipo === 'pdf') irPagLado(pagLadoPDF() - 1); else if (lado.rend) lado.rend.prev(); };
$('#lado-cap').onchange = e => { if (e.target.value !== '') irCapLado(+e.target.value); e.target.blur(); };
$('#lado-sync').onchange = e => { dados.prefs.ladoSync = e.target.value; gravar(); lado.ultimaSync = ''; acompanharLado(true); e.target.blur(); };
const fonteLado = d => {
  if (lado.tipo === 'pdf') return;
  lado.fonte = Math.max(60, Math.min(250, lado.fonte + d * 10)); dados.prefs.ladoFonte = lado.fonte; gravar();
  if (lado.rend) lado.rend.themes.fontSize(lado.fonte + '%');
};
$('#lado-mais').onclick = () => fonteLado(1);
$('#lado-menos').onclick = () => fonteLado(-1);

/* EPUB: vários capítulos no mesmo arquivo ("livro.xhtml#cap3"): acha a página exata de cada um pela âncora */
async function refinarSumarioEPUB() {
  const meu = epub, itens = sumario.itens;
  if (!meu || !meu.locaisProntos || !itens.length) return;
  const porSecao = new Map();
  for (const it of itens) if (it.indice != null) porSecao.set(it.indice, (porSecao.get(it.indice) || 0) + 1);
  const docs = new Map();
  let mudou = false;
  for (const it of itens) {
    const ancora = String(it.href || '').split('#')[1];
    if (!ancora || it.indice == null || porSecao.get(it.indice) < 2) continue;
    try {
      const sec = meu.book.spine.get(it.indice);
      let doc = docs.get(sec.index);
      if (!doc) { const h = await meu.book.load(sec.url); doc = typeof h === 'string' ? new DOMParser().parseFromString(h, 'application/xhtml+xml') : h; docs.set(sec.index, doc); }
      if (epub !== meu || sumario.itens !== itens) return;
      let id = ancora; try { id = decodeURIComponent(ancora); } catch (e) {}
      const el = doc.getElementById(id) || doc.querySelector(`[name="${CSS.escape(id)}"]`);
      if (!el) continue;
      const cfi = sec.cfiFromElement(el);
      const loc = meu.book.locations.locationFromCfi(cfi);
      if (loc >= 0) { it.pagExata = loc + 1; mudou = true; }
    } catch (e) {}
  }
  if (mudou && epub === meu && sumario.itens === itens) { sumario.marcas = ''; desenharSumarioPainel(); atualizarCapitulo(); }
}
