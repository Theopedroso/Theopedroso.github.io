/* =====================================================================
   Central de Compras — app 100% no navegador (localStorage).
   Serve qualquer profissional de compras: cotações/comparação de preços,
   cadastro de fornecedores, pedidos de compra e indicadores.
   ===================================================================== */
(function () {
  "use strict";

  const STORAGE_KEY = "compras_v1";
  const THEME_KEY = "compras_theme";

  const ORDER_STATUS = {
    aberto:    { label: "Aberto",    badge: "badge-open" },
    aprovado:  { label: "Aprovado",  badge: "badge-approved" },
    enviado:   { label: "Enviado",   badge: "badge-sent" },
    recebido:  { label: "Recebido",  badge: "badge-received" },
    cancelado: { label: "Cancelado", badge: "badge-cancelled" },
  };
  const OPEN_STATUSES = ["aberto", "aprovado", "enviado"];

  /* ---------- Estado ---------- */
  let state = load();

  function emptyState() {
    return { suppliers: [], quotes: [], orders: [], seq: { order: 0 } };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      const data = JSON.parse(raw);
      return Object.assign(emptyState(), data);
    } catch (e) {
      return emptyState();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      toast("Não foi possível salvar (armazenamento cheio?)");
    }
  }

  /* ---------- Utilidades ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function money(n) {
    const v = Number(n) || 0;
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  function num(n, d) {
    return (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: d == null ? 2 : d });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }
  function parseNumber(v) {
    if (typeof v === "number") return v;
    if (!v) return 0;
    const s = String(v).trim().replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }
  function todayISO() { return new Date().toISOString().slice(0, 10); }
  function fmtDate(iso) {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  }
  function daysUntil(iso) {
    if (!iso) return null;
    const t = new Date(iso + "T00:00:00");
    const now = new Date(); now.setHours(0, 0, 0, 0);
    return Math.round((t - now) / 86400000);
  }

  function supplierName(id) {
    const s = state.suppliers.find((x) => x.id === id);
    return s ? s.name : "";
  }
  function categories() {
    const set = new Set();
    state.suppliers.forEach((s) => s.category && set.add(s.category));
    state.quotes.forEach((q) => q.category && set.add(q.category));
    state.orders.forEach((o) => o.category && set.add(o.category));
    return [...set].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }

  /* Melhor oferta e economia de uma cotação */
  function quoteStats(q) {
    const offers = (q.offers || []).filter((o) => o.price > 0);
    if (!offers.length) return { count: (q.offers || []).length, best: null, savings: 0, max: 0 };
    const sorted = [...offers].sort((a, b) => a.price - b.price);
    const best = sorted[0];
    const max = sorted[sorted.length - 1].price;
    const qty = Number(q.quantity) || 1;
    const savings = (max - best.price) * qty; // economia vs. oferta mais cara
    return { count: (q.offers || []).length, best, max, savings, qty };
  }

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.innerHTML =
      '<svg viewBox="0 0 24 24" class="icon"><polyline points="20 6 9 17 4 12"/></svg>' + esc(msg);
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /* ---------- Tema ---------- */
  const sunIcon = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
  const moonIcon = '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>';
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    $("#theme-icon").innerHTML = t === "light" ? moonIcon : sunIcon;
  }
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || "dark";
    applyTheme(saved);
    $("#theme-toggle").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  }

  /* ---------- Modal ---------- */
  function openModal(title, bodyHTML, footHTML) {
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = bodyHTML;
    $("#modal-foot").innerHTML = footHTML || "";
    $("#modal").hidden = false;
    document.body.style.overflow = "hidden";
    const first = $("#modal-body input, #modal-body select, #modal-body textarea");
    if (first) setTimeout(() => first.focus(), 40);
  }
  function closeModal() {
    $("#modal").hidden = true;
    document.body.style.overflow = "";
  }

  function categoryDatalist(id) {
    return `<datalist id="${id}">${categories().map((c) => `<option value="${esc(c)}">`).join("")}</datalist>`;
  }
  function supplierOptions(selected) {
    const opts = state.suppliers
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((s) => `<option value="${s.id}" ${s.id === selected ? "selected" : ""}>${esc(s.name)}</option>`)
      .join("");
    return `<option value="">— selecione —</option>${opts}`;
  }

  /* =====================================================================
     NAVEGAÇÃO DE ABAS
     ===================================================================== */
  const renderers = {
    painel: renderPainel,
    cotacoes: renderCotacoes,
    fornecedores: renderFornecedores,
    pedidos: renderPedidos,
  };
  let activeTab = "painel";

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    $("#tab-" + tab).classList.remove("hidden");
    renderActive();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function renderActive() { renderers[activeTab](); }

  /* =====================================================================
     PAINEL (indicadores)
     ===================================================================== */
  function renderPainel() {
    const el = $("#tab-painel");
    const orders = state.orders;
    const active = orders.filter((o) => o.status !== "cancelado");

    const totalComprado = active.reduce((s, o) => s + (o.total || 0), 0);
    const pendentes = orders.filter((o) => OPEN_STATUSES.includes(o.status));
    const pendenteValor = pendentes.reduce((s, o) => s + (o.total || 0), 0);
    const economia = state.quotes.reduce((s, q) => s + quoteStats(q).savings, 0);
    const fornecedoresAtivos = state.suppliers.length;

    // gastos por categoria (pedidos não cancelados)
    const byCat = {};
    active.forEach((o) => {
      const c = o.category || "Sem categoria";
      byCat[c] = (byCat[c] || 0) + (o.total || 0);
    });
    const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const catMax = catRows.length ? catRows[0][1] : 0;

    // prazos: pendentes com data de entrega, ordenados
    const prazos = pendentes
      .filter((o) => o.expectedAt)
      .sort((a, b) => a.expectedAt.localeCompare(b.expectedAt))
      .slice(0, 6);

    const recentesCot = state.quotes.slice().reverse().slice(0, 5);

    if (!orders.length && !state.quotes.length && !state.suppliers.length) {
      el.innerHTML = emptyBlock(
        "Comece sua central de compras",
        "Cadastre fornecedores, monte cotações para comparar preços e registre pedidos. Tudo fica salvo só no seu navegador.",
        [
          `<button class="btn btn-primary" data-act="seed">Carregar dados de exemplo</button>`,
          `<button class="btn btn-ghost" data-go="fornecedores">Cadastrar fornecedor</button>`,
        ]
      );
      bindPainelActions(el);
      return;
    }

    el.innerHTML = `
      <div class="section-head">
        <div><h2>Painel</h2><p>Visão geral das suas compras</p></div>
      </div>

      <div class="grid grid-kpi" style="margin-bottom:20px">
        <div class="kpi accent-brand">
          <span class="kpi-label">${ic.cart}Total comprado</span>
          <span class="kpi-value">${money(totalComprado)}</span>
          <span class="kpi-sub">${active.length} pedido(s)</span>
        </div>
        <div class="kpi accent-green">
          <span class="kpi-label">${ic.save}Economia em cotações</span>
          <span class="kpi-value">${money(economia)}</span>
          <span class="kpi-sub">${state.quotes.length} cotação(ões)</span>
        </div>
        <div class="kpi accent-amber">
          <span class="kpi-label">${ic.clock}Pedidos pendentes</span>
          <span class="kpi-value">${pendentes.length}</span>
          <span class="kpi-sub">${money(pendenteValor)} em aberto</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">${ic.supplier}Fornecedores</span>
          <span class="kpi-value">${fornecedoresAtivos}</span>
          <span class="kpi-sub">cadastrados</span>
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-title">${ic.chart}Gastos por categoria</div>
          ${catRows.length ? catRows.map(([c, v]) => `
            <div class="bar-row">
              <span class="bar-label">${esc(c)}</span>
              <span class="bar-val">${money(v)}</span>
              <div class="bar-track"><div class="bar-fill" style="width:${catMax ? Math.max(6, (v / catMax) * 100) : 0}%"></div></div>
            </div>`).join("") : `<p class="row-sub">Nenhum pedido registrado ainda.</p>`}
        </div>

        <div class="card">
          <div class="card-title">${ic.clock}Próximas entregas</div>
          ${prazos.length ? `<div class="list">${prazos.map(prazoRow).join("")}</div>`
            : `<p class="row-sub">Sem pedidos com data de entrega em aberto.</p>`}
        </div>
      </div>

      <div class="card" style="margin-top:14px">
        <div class="card-title">${ic.chart}Cotações recentes</div>
        ${recentesCot.length ? `<div class="list">${recentesCot.map(quoteMiniRow).join("")}</div>`
          : `<p class="row-sub">Nenhuma cotação criada ainda.</p>`}
      </div>
    `;

    bindPainelActions(el);
  }

  function bindPainelActions(el) {
    el.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.go)));
    el.querySelectorAll("[data-act='seed']").forEach((b) => b.addEventListener("click", seedDemo));
  }

  function prazoRow(o) {
    const d = daysUntil(o.expectedAt);
    let tag;
    if (d < 0) tag = `<span class="badge badge-late">Atrasado ${Math.abs(d)}d</span>`;
    else if (d === 0) tag = `<span class="badge badge-approved">Hoje</span>`;
    else tag = `<span class="badge badge-cat">em ${d}d</span>`;
    return `
      <div class="row">
        <div class="row-main">
          <div class="row-title">${esc(o.description)}</div>
          <div class="row-sub">${esc(supplierName(o.supplierId) || o.supplierText || "—")} · ${fmtDate(o.expectedAt)}</div>
        </div>
        <div class="row-end">
          <div class="row-amount">${money(o.total)}</div>
          ${tag}
        </div>
      </div>`;
  }

  function quoteMiniRow(q) {
    const st = quoteStats(q);
    return `
      <div class="row">
        <div class="row-main">
          <div class="row-title">${esc(q.title)}</div>
          <div class="row-sub">${esc(q.category || "Sem categoria")} · ${st.count} oferta(s)</div>
        </div>
        <div class="row-end">
          ${st.best ? `<div class="row-amount">${money(st.best.price)}</div><div class="row-sub">${esc(st.best.supplierName)}</div>`
            : `<span class="row-sub">sem ofertas</span>`}
        </div>
      </div>`;
  }

  /* =====================================================================
     FORNECEDORES
     ===================================================================== */
  let supplierFilter = "";
  function renderFornecedores() {
    const el = $("#tab-fornecedores");
    const q = supplierFilter.trim().toLowerCase();
    const list = state.suppliers
      .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.category || "").toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

    el.innerHTML = `
      <div class="section-head">
        <div><h2>Fornecedores</h2><p>${state.suppliers.length} cadastrado(s)</p></div>
        <button class="btn btn-primary" id="add-supplier">${ic.plus}Novo fornecedor</button>
      </div>
      <div class="toolbar">
        <div class="field"><input type="search" id="supplier-search" placeholder="Buscar por nome ou categoria..." value="${esc(supplierFilter)}"></div>
      </div>
      ${list.length ? `<div class="grid grid-2">${list.map(supplierCard).join("")}</div>`
        : (state.suppliers.length
            ? `<p class="row-sub">Nenhum fornecedor encontrado para a busca.</p>`
            : emptyBlock("Nenhum fornecedor ainda", "Cadastre seus fornecedores com contato, condições de pagamento e prazo de entrega.", [`<button class="btn btn-primary" id="add-supplier-2">${ic.plus}Cadastrar fornecedor</button>`]))}
    `;

    const search = $("#supplier-search");
    if (search) search.addEventListener("input", (e) => { supplierFilter = e.target.value; renderFornecedoresDebounced(); });
    [$("#add-supplier"), $("#add-supplier-2")].forEach((b) => b && b.addEventListener("click", () => supplierForm()));
    el.querySelectorAll("[data-edit-supplier]").forEach((b) => b.addEventListener("click", () => supplierForm(b.dataset.editSupplier)));
    el.querySelectorAll("[data-del-supplier]").forEach((b) => b.addEventListener("click", () => deleteSupplier(b.dataset.delSupplier)));
  }
  let fornDebounce;
  function renderFornecedoresDebounced() {
    clearTimeout(fornDebounce);
    fornDebounce = setTimeout(() => {
      const val = supplierFilter;
      renderFornecedores();
      const s = $("#supplier-search");
      if (s) { s.focus(); s.value = val; s.setSelectionRange(val.length, val.length); }
    }, 180);
  }

  function stars(r) {
    r = Number(r) || 0;
    let out = "";
    for (let i = 1; i <= 5; i++) out += i <= r ? "★" : `<span class="off">★</span>`;
    return `<span class="stars">${out}</span>`;
  }

  function supplierCard(s) {
    const lines = [];
    if (s.contact) lines.push(`<div class="entity-line">${ic.user}<b>${esc(s.contact)}</b></div>`);
    if (s.phone) lines.push(`<div class="entity-line">${ic.phone}${esc(s.phone)}</div>`);
    if (s.email) lines.push(`<div class="entity-line">${ic.mail}${esc(s.email)}</div>`);
    if (s.payment) lines.push(`<div class="entity-line">${ic.card}Pagamento: ${esc(s.payment)}</div>`);
    if (s.leadTime) lines.push(`<div class="entity-line">${ic.truck}Entrega: ${esc(s.leadTime)} dia(s)</div>`);
    if (s.notes) lines.push(`<div class="entity-line">${ic.note}${esc(s.notes)}</div>`);
    return `
      <div class="entity">
        <div class="entity-head">
          <div>
            <div class="entity-name">${esc(s.name)}</div>
            <div class="entity-meta">${s.category ? `<span class="badge badge-cat">${esc(s.category)}</span>` : ""}</div>
          </div>
          ${s.rating ? stars(s.rating) : ""}
        </div>
        <div class="entity-body">${lines.join("") || '<div class="entity-line">Sem dados extras.</div>'}</div>
        <div class="entity-foot">
          <button class="btn btn-ghost btn-sm" data-edit-supplier="${s.id}">${ic.edit}Editar</button>
          <button class="btn btn-danger btn-sm" data-del-supplier="${s.id}">Excluir</button>
        </div>
      </div>`;
  }

  function supplierForm(id) {
    const s = id ? state.suppliers.find((x) => x.id === id) : null;
    const body = `
      <div class="field"><label>Nome do fornecedor *</label><input id="f-name" value="${esc(s ? s.name : "")}" placeholder="Ex: Distribuidora Alfa"></div>
      <div class="field-row two">
        <div class="field"><label>Categoria</label><input id="f-cat" list="cat-list" value="${esc(s ? s.category : "")}" placeholder="Ex: Matéria-prima">${categoryDatalist("cat-list")}</div>
        <div class="field"><label>Avaliação</label>
          <select id="f-rating">
            ${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${s && Number(s.rating) === n ? "selected" : ""}>${n === 0 ? "— sem nota —" : "★".repeat(n)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="field-row two">
        <div class="field"><label>Contato</label><input id="f-contact" value="${esc(s ? s.contact : "")}" placeholder="Nome do vendedor"></div>
        <div class="field"><label>Telefone / WhatsApp</label><input id="f-phone" value="${esc(s ? s.phone : "")}" placeholder="(00) 00000-0000"></div>
      </div>
      <div class="field"><label>E-mail</label><input id="f-email" type="email" value="${esc(s ? s.email : "")}" placeholder="vendas@fornecedor.com"></div>
      <div class="field-row two">
        <div class="field"><label>Condições de pagamento</label><input id="f-payment" value="${esc(s ? s.payment : "")}" placeholder="Ex: 30/60 dias, à vista"></div>
        <div class="field"><label>Prazo de entrega (dias)</label><input id="f-lead" type="number" min="0" value="${esc(s ? s.leadTime : "")}" placeholder="Ex: 7"></div>
      </div>
      <div class="field"><label>Observações</label><textarea id="f-notes" placeholder="Anotações, produtos fornecidos...">${esc(s ? s.notes : "")}</textarea></div>
    `;
    const foot = `
      <button class="btn btn-ghost" id="m-cancel">Cancelar</button>
      <button class="btn btn-primary" id="m-save">${s ? "Salvar" : "Cadastrar"}</button>`;
    openModal(s ? "Editar fornecedor" : "Novo fornecedor", body, foot);
    $("#m-cancel").addEventListener("click", closeModal);
    $("#m-save").addEventListener("click", () => {
      const name = $("#f-name").value.trim();
      if (!name) { $("#f-name").focus(); toast("Informe o nome"); return; }
      const rec = {
        id: s ? s.id : uid(),
        name,
        category: $("#f-cat").value.trim(),
        rating: Number($("#f-rating").value) || 0,
        contact: $("#f-contact").value.trim(),
        phone: $("#f-phone").value.trim(),
        email: $("#f-email").value.trim(),
        payment: $("#f-payment").value.trim(),
        leadTime: $("#f-lead").value.trim(),
        notes: $("#f-notes").value.trim(),
      };
      if (s) Object.assign(s, rec);
      else state.suppliers.push(rec);
      save(); closeModal(); renderActive();
      toast(s ? "Fornecedor atualizado" : "Fornecedor cadastrado");
    });
  }

  function deleteSupplier(id) {
    const s = state.suppliers.find((x) => x.id === id);
    if (!s) return;
    confirmModal("Excluir fornecedor", `Remover <b>${esc(s.name)}</b>? As cotações e pedidos existentes mantêm o nome registrado.`, () => {
      state.suppliers = state.suppliers.filter((x) => x.id !== id);
      save(); closeModal(); renderActive();
      toast("Fornecedor excluído");
    });
  }

  /* =====================================================================
     COTAÇÕES
     ===================================================================== */
  function renderCotacoes() {
    const el = $("#tab-cotacoes");
    const list = state.quotes.slice().reverse();
    el.innerHTML = `
      <div class="section-head">
        <div><h2>Cotações</h2><p>Compare preços de vários fornecedores</p></div>
        <button class="btn btn-primary" id="add-quote">${ic.plus}Nova cotação</button>
      </div>
      ${list.length ? `<div class="grid grid-2">${list.map(quoteCard).join("")}</div>`
        : emptyBlock("Nenhuma cotação ainda", "Monte uma cotação, lance os preços de cada fornecedor e veja na hora o mais barato e quanto você economiza.", [`<button class="btn btn-primary" id="add-quote-2">${ic.plus}Criar cotação</button>`])}
    `;
    [$("#add-quote"), $("#add-quote-2")].forEach((b) => b && b.addEventListener("click", () => quoteForm()));
    el.querySelectorAll("[data-open-quote]").forEach((b) => b.addEventListener("click", () => quoteDetail(b.dataset.openQuote)));
  }

  function quoteCard(q) {
    const st = quoteStats(q);
    return `
      <div class="entity">
        <div class="entity-head">
          <div>
            <div class="entity-name">${esc(q.title)}</div>
            <div class="entity-meta">${q.category ? `<span class="badge badge-cat">${esc(q.category)}</span> ` : ""}<span class="row-sub">${num(q.quantity)} ${esc(q.unit || "un")}</span></div>
          </div>
          ${st.savings > 0 ? `<span class="badge badge-save">${ic.save}economia ${money(st.savings)}</span>` : ""}
        </div>
        <div class="entity-body">
          ${st.best
            ? `<div class="entity-line">${ic.trophy}<b>Melhor: ${esc(st.best.supplierName)}</b> — ${money(st.best.price)}/un</div>
               <div class="entity-line">${ic.list}${st.count} oferta(s) comparada(s)</div>`
            : `<div class="entity-line">${ic.list}${st.count} oferta(s) — adicione preços</div>`}
        </div>
        <div class="entity-foot">
          <button class="btn btn-ghost btn-sm" data-open-quote="${q.id}">${ic.eye}Abrir / comparar</button>
        </div>
      </div>`;
  }

  function quoteForm(id) {
    const q = id ? state.quotes.find((x) => x.id === id) : null;
    const body = `
      <div class="field"><label>O que está cotando? *</label><input id="q-title" value="${esc(q ? q.title : "")}" placeholder="Ex: Papel A4 75g, Notebook i5..."></div>
      <div class="field-row two">
        <div class="field"><label>Categoria</label><input id="q-cat" list="cat-list" value="${esc(q ? q.category : "")}" placeholder="Ex: Escritório">${categoryDatalist("cat-list")}</div>
        <div class="field"><label>Unidade</label><input id="q-unit" value="${esc(q ? q.unit : "")}" placeholder="un, cx, kg, m..."></div>
      </div>
      <div class="field"><label>Quantidade</label><input id="q-qty" type="text" inputmode="decimal" value="${esc(q ? q.quantity : "1")}" placeholder="1"></div>
    `;
    const foot = `
      <button class="btn btn-ghost" id="m-cancel">Cancelar</button>
      <button class="btn btn-primary" id="m-save">${q ? "Salvar" : "Criar e adicionar ofertas"}</button>`;
    openModal(q ? "Editar cotação" : "Nova cotação", body, foot);
    $("#m-cancel").addEventListener("click", closeModal);
    $("#m-save").addEventListener("click", () => {
      const title = $("#q-title").value.trim();
      if (!title) { $("#q-title").focus(); toast("Informe o que está cotando"); return; }
      const rec = {
        title,
        category: $("#q-cat").value.trim(),
        unit: $("#q-unit").value.trim() || "un",
        quantity: parseNumber($("#q-qty").value) || 1,
      };
      if (q) { Object.assign(q, rec); save(); closeModal(); renderActive(); toast("Cotação atualizada"); }
      else {
        const nq = Object.assign({ id: uid(), createdAt: todayISO(), offers: [] }, rec);
        state.quotes.push(nq); save(); renderActive();
        quoteDetail(nq.id);
        toast("Cotação criada");
      }
    });
  }

  function quoteDetail(id) {
    const q = state.quotes.find((x) => x.id === id);
    if (!q) return;
    const st = quoteStats(q);
    const offers = (q.offers || []).slice().sort((a, b) => (a.price || Infinity) - (b.price || Infinity));

    const offersHTML = offers.length ? offers.map((o) => {
      const isBest = st.best && o.id === st.best.id && o.price > 0;
      const totalLine = (Number(o.price) || 0) * (Number(q.quantity) || 1);
      return `
        <div class="offer ${isBest ? "best" : ""}">
          <div class="offer-main">
            <div class="offer-name">${esc(o.supplierName)} ${isBest ? `<span class="badge badge-save">melhor preço</span>` : ""}</div>
            <div class="offer-sub">${o.notes ? esc(o.notes) : "—"}</div>
          </div>
          <div class="offer-price">${money(o.price)}<small>total ${money(totalLine)}</small></div>
          <div style="display:flex;gap:6px">
            <button class="icon-btn" data-edit-offer="${o.id}" aria-label="Editar oferta" style="width:34px;height:34px">${ic.edit}</button>
            <button class="icon-btn" data-del-offer="${o.id}" aria-label="Excluir oferta" style="width:34px;height:34px">${ic.trash}</button>
          </div>
        </div>`;
    }).join("") : `<p class="row-sub">Nenhuma oferta ainda. Adicione o preço de cada fornecedor abaixo.</p>`;

    const body = `
      <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:4px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          ${q.category ? `<span class="badge badge-cat">${esc(q.category)}</span>` : ""}
          <span class="row-sub">${num(q.quantity)} ${esc(q.unit || "un")}</span>
          ${st.savings > 0 ? `<span class="badge badge-save">economia ${money(st.savings)}</span>` : ""}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px">${offersHTML}</div>
      <button class="btn btn-ghost btn-block" id="add-offer">${ic.plus}Adicionar oferta</button>
      ${st.best ? `<button class="btn btn-primary btn-block" id="to-order">${ic.cart}Gerar pedido com ${esc(st.best.supplierName)} (${money(st.best.price)}/un)</button>` : ""}
    `;
    const foot = `
      <button class="btn btn-ghost" id="m-edit-quote">${ic.edit}Editar</button>
      <button class="btn btn-danger" id="m-del-quote">Excluir</button>
      <button class="btn btn-ghost" id="m-close">Fechar</button>`;
    openModal(q.title, body, foot);

    $("#m-close").addEventListener("click", closeModal);
    $("#m-edit-quote").addEventListener("click", () => quoteForm(q.id));
    $("#m-del-quote").addEventListener("click", () => {
      confirmModal("Excluir cotação", `Remover a cotação <b>${esc(q.title)}</b>?`, () => {
        state.quotes = state.quotes.filter((x) => x.id !== q.id);
        save(); closeModal(); renderActive(); toast("Cotação excluída");
      });
    });
    $("#add-offer").addEventListener("click", () => offerForm(q.id));
    const toOrder = $("#to-order");
    if (toOrder) toOrder.addEventListener("click", () => {
      closeModal();
      orderForm(null, { from: q, offer: st.best });
    });
    $("#modal-body").querySelectorAll("[data-edit-offer]").forEach((b) => b.addEventListener("click", () => offerForm(q.id, b.dataset.editOffer)));
    $("#modal-body").querySelectorAll("[data-del-offer]").forEach((b) => b.addEventListener("click", () => {
      q.offers = q.offers.filter((o) => o.id !== b.dataset.delOffer);
      save(); quoteDetail(q.id);
    }));
  }

  function offerForm(quoteId, offerId) {
    const q = state.quotes.find((x) => x.id === quoteId);
    if (!q) return;
    const o = offerId ? q.offers.find((x) => x.id === offerId) : null;
    const body = `
      <div class="field"><label>Fornecedor</label>
        <select id="o-supplier">${supplierOptions(o ? o.supplierId : "")}</select>
      </div>
      <div class="field"><label>Ou digite o nome (fornecedor não cadastrado)</label><input id="o-name" value="${esc(o && !o.supplierId ? o.supplierName : "")}" placeholder="Nome do fornecedor"></div>
      <div class="field-row two">
        <div class="field"><label>Preço unitário (R$) *</label><input id="o-price" type="text" inputmode="decimal" value="${o ? num(o.price) : ""}" placeholder="0,00"></div>
        <div class="field"><label>Observação</label><input id="o-notes" value="${esc(o ? o.notes : "")}" placeholder="Prazo, frete incluso..."></div>
      </div>
      <p class="row-sub">Quantidade da cotação: ${num(q.quantity)} ${esc(q.unit || "un")}</p>
    `;
    const foot = `
      <button class="btn btn-ghost" id="o-cancel">Voltar</button>
      <button class="btn btn-primary" id="o-save">${o ? "Salvar" : "Adicionar"}</button>`;
    openModal(o ? "Editar oferta" : "Nova oferta", body, foot);
    $("#o-cancel").addEventListener("click", () => quoteDetail(q.id));
    $("#o-save").addEventListener("click", () => {
      const price = parseNumber($("#o-price").value);
      const supId = $("#o-supplier").value;
      const typed = $("#o-name").value.trim();
      const name = supId ? supplierName(supId) : typed;
      if (!name) { toast("Escolha ou digite o fornecedor"); return; }
      if (price <= 0) { $("#o-price").focus(); toast("Informe o preço"); return; }
      const rec = { id: o ? o.id : uid(), supplierId: supId || "", supplierName: name, price, notes: $("#o-notes").value.trim() };
      if (o) Object.assign(o, rec); else q.offers.push(rec);
      save(); quoteDetail(q.id);
    });
  }

  /* =====================================================================
     PEDIDOS
     ===================================================================== */
  let orderFilter = "todos";
  function renderPedidos() {
    const el = $("#tab-pedidos");
    const all = state.orders.slice().reverse();
    const list = orderFilter === "todos"
      ? all
      : orderFilter === "pendentes"
        ? all.filter((o) => OPEN_STATUSES.includes(o.status))
        : all.filter((o) => o.status === orderFilter);

    const chips = [["todos", "Todos"], ["pendentes", "Pendentes"], ["aberto", "Abertos"], ["aprovado", "Aprovados"], ["enviado", "Enviados"], ["recebido", "Recebidos"]];

    el.innerHTML = `
      <div class="section-head">
        <div><h2>Pedidos de compra</h2><p>${state.orders.length} pedido(s) registrados</p></div>
        <button class="btn btn-primary" id="add-order">${ic.plus}Novo pedido</button>
      </div>
      <div class="tabs" style="margin-top:0">
        ${chips.map(([v, l]) => `<button class="tab ${orderFilter === v ? "active" : ""}" data-filter="${v}">${l}</button>`).join("")}
      </div>
      ${list.length ? `<div class="grid grid-2">${list.map(orderCard).join("")}</div>`
        : (state.orders.length
            ? `<p class="row-sub">Nenhum pedido neste filtro.</p>`
            : emptyBlock("Nenhum pedido ainda", "Registre pedidos de compra, acompanhe o status (aberto, aprovado, enviado, recebido) e os prazos de entrega.", [`<button class="btn btn-primary" id="add-order-2">${ic.plus}Registrar pedido</button>`]))}
    `;
    [$("#add-order"), $("#add-order-2")].forEach((b) => b && b.addEventListener("click", () => orderForm()));
    el.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => { orderFilter = b.dataset.filter; renderPedidos(); }));
    el.querySelectorAll("[data-edit-order]").forEach((b) => b.addEventListener("click", () => orderForm(b.dataset.editOrder)));
    el.querySelectorAll("[data-del-order]").forEach((b) => b.addEventListener("click", () => deleteOrder(b.dataset.delOrder)));
    el.querySelectorAll("[data-status-order]").forEach((sel) => sel.addEventListener("change", () => {
      const o = state.orders.find((x) => x.id === sel.dataset.statusOrder);
      if (o) {
        o.status = sel.value;
        if (o.status === "recebido" && !o.receivedAt) o.receivedAt = todayISO();
        save(); renderPedidos(); toast("Status atualizado");
      }
    }));
  }

  function orderCard(o) {
    const st = ORDER_STATUS[o.status] || ORDER_STATUS.aberto;
    const d = o.expectedAt ? daysUntil(o.expectedAt) : null;
    const late = OPEN_STATUSES.includes(o.status) && d != null && d < 0;
    return `
      <div class="entity">
        <div class="entity-head">
          <div>
            <div class="entity-name">${esc(o.description)}</div>
            <div class="entity-meta">
              <span class="row-sub">#${esc(o.number)}</span>
              ${o.category ? ` · <span class="badge badge-cat">${esc(o.category)}</span>` : ""}
            </div>
          </div>
          <span class="badge ${st.badge}">${st.label}</span>
        </div>
        <div class="entity-body">
          <div class="entity-line">${ic.supplier}<b>${esc(supplierName(o.supplierId) || o.supplierText || "—")}</b></div>
          <div class="entity-line">${ic.list}${num(o.quantity)} ${esc(o.unit || "un")} × ${money(o.unitPrice)} = <b>&nbsp;${money(o.total)}</b></div>
          <div class="entity-line">${ic.clock}Pedido ${fmtDate(o.requestedAt)} · Entrega ${fmtDate(o.expectedAt)} ${late ? `<span class="badge badge-late">atrasado</span>` : ""}</div>
          ${o.requester ? `<div class="entity-line">${ic.user}Solicitante: ${esc(o.requester)}</div>` : ""}
          ${o.notes ? `<div class="entity-line">${ic.note}${esc(o.notes)}</div>` : ""}
        </div>
        <div class="entity-foot" style="align-items:center">
          <select class="btn btn-ghost btn-sm" data-status-order="${o.id}" style="padding-right:10px">
            ${Object.entries(ORDER_STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${v.label}</option>`).join("")}
          </select>
          <button class="btn btn-ghost btn-sm" data-edit-order="${o.id}">${ic.edit}Editar</button>
          <button class="btn btn-danger btn-sm" data-del-order="${o.id}">Excluir</button>
        </div>
      </div>`;
  }

  function orderForm(id, prefill) {
    const o = id ? state.orders.find((x) => x.id === id) : null;
    let desc = "", cat = "", unit = "un", qty = "1", price = "", supId = "", supText = "";
    if (o) { desc = o.description; cat = o.category; unit = o.unit; qty = o.quantity; price = o.unitPrice; supId = o.supplierId; supText = o.supplierText; }
    else if (prefill && prefill.from) {
      desc = prefill.from.title; cat = prefill.from.category; unit = prefill.from.unit; qty = prefill.from.quantity;
      if (prefill.offer) { price = prefill.offer.price; supId = prefill.offer.supplierId; supText = prefill.offer.supplierId ? "" : prefill.offer.supplierName; }
    }

    const body = `
      <div class="field"><label>Descrição do item *</label><input id="d-desc" value="${esc(desc)}" placeholder="Ex: Papel A4 75g — 10 caixas"></div>
      <div class="field"><label>Fornecedor</label><select id="d-supplier">${supplierOptions(supId)}</select></div>
      <div class="field"><label>Ou nome do fornecedor (não cadastrado)</label><input id="d-suptext" value="${esc(supText)}" placeholder="Opcional"></div>
      <div class="field-row two">
        <div class="field"><label>Categoria</label><input id="d-cat" list="cat-list" value="${esc(cat)}" placeholder="Ex: Escritório">${categoryDatalist("cat-list")}</div>
        <div class="field"><label>Unidade</label><input id="d-unit" value="${esc(unit)}" placeholder="un, cx, kg..."></div>
      </div>
      <div class="field-row two">
        <div class="field"><label>Quantidade *</label><input id="d-qty" type="text" inputmode="decimal" value="${esc(qty)}" placeholder="1"></div>
        <div class="field"><label>Preço unitário (R$) *</label><input id="d-price" type="text" inputmode="decimal" value="${price ? num(price) : ""}" placeholder="0,00"></div>
      </div>
      <div class="field-row two">
        <div class="field"><label>Data do pedido</label><input id="d-req" type="date" value="${esc(o ? o.requestedAt : todayISO())}"></div>
        <div class="field"><label>Previsão de entrega</label><input id="d-exp" type="date" value="${esc(o ? o.expectedAt : "")}"></div>
      </div>
      <div class="field-row two">
        <div class="field"><label>Status</label>
          <select id="d-status">${Object.entries(ORDER_STATUS).map(([k, v]) => `<option value="${k}" ${o && o.status === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
        </div>
        <div class="field"><label>Solicitante</label><input id="d-requester" value="${esc(o ? o.requester : "")}" placeholder="Quem pediu"></div>
      </div>
      <div class="field"><label>Observações</label><textarea id="d-notes" placeholder="Centro de custo, nº da NF, condições...">${esc(o ? o.notes : "")}</textarea></div>
      <p class="row-sub" id="d-total">Total: ${money(parseNumber(qty) * parseNumber(price))}</p>
    `;
    const foot = `
      <button class="btn btn-ghost" id="m-cancel">Cancelar</button>
      <button class="btn btn-primary" id="m-save">${o ? "Salvar" : "Registrar pedido"}</button>`;
    openModal(o ? "Editar pedido" : "Novo pedido", body, foot);

    const recalc = () => { $("#d-total").textContent = "Total: " + money(parseNumber($("#d-qty").value) * parseNumber($("#d-price").value)); };
    $("#d-qty").addEventListener("input", recalc);
    $("#d-price").addEventListener("input", recalc);
    $("#m-cancel").addEventListener("click", closeModal);
    $("#m-save").addEventListener("click", () => {
      const description = $("#d-desc").value.trim();
      if (!description) { $("#d-desc").focus(); toast("Informe a descrição"); return; }
      const quantity = parseNumber($("#d-qty").value) || 0;
      const unitPrice = parseNumber($("#d-price").value) || 0;
      const supplierId = $("#d-supplier").value;
      const rec = {
        id: o ? o.id : uid(),
        number: o ? o.number : nextOrderNumber(),
        description,
        supplierId,
        supplierText: supplierId ? "" : $("#d-suptext").value.trim(),
        category: $("#d-cat").value.trim(),
        unit: $("#d-unit").value.trim() || "un",
        quantity,
        unitPrice,
        total: quantity * unitPrice,
        requestedAt: $("#d-req").value || todayISO(),
        expectedAt: $("#d-exp").value || "",
        status: $("#d-status").value,
        requester: $("#d-requester").value.trim(),
        notes: $("#d-notes").value.trim(),
      };
      if (rec.status === "recebido") rec.receivedAt = (o && o.receivedAt) || todayISO();
      if (o) Object.assign(o, rec); else state.orders.push(rec);
      save(); closeModal(); switchTab("pedidos");
      toast(o ? "Pedido atualizado" : "Pedido registrado");
    });
  }

  function nextOrderNumber() {
    state.seq = state.seq || { order: 0 };
    state.seq.order = (state.seq.order || 0) + 1;
    const yy = new Date().getFullYear();
    return `${yy}-${String(state.seq.order).padStart(3, "0")}`;
  }

  function deleteOrder(id) {
    const o = state.orders.find((x) => x.id === id);
    if (!o) return;
    confirmModal("Excluir pedido", `Remover o pedido <b>#${esc(o.number)}</b> — ${esc(o.description)}?`, () => {
      state.orders = state.orders.filter((x) => x.id !== id);
      save(); closeModal(); renderActive(); toast("Pedido excluído");
    });
  }

  /* =====================================================================
     Blocos auxiliares / confirmação
     ===================================================================== */
  function emptyBlock(title, text, actions) {
    return `
      <div class="empty">
        ${ic.box}
        <h3>${esc(title)}</h3>
        <p>${esc(text)}</p>
        <div class="empty-actions">${(actions || []).join("")}</div>
      </div>`;
  }

  function confirmModal(title, html, onYes) {
    const body = `<p style="color:var(--text-dim)">${html}</p>`;
    const foot = `<button class="btn btn-ghost" id="c-no">Cancelar</button><button class="btn btn-danger" id="c-yes">Excluir</button>`;
    openModal(title, body, foot);
    $("#c-no").addEventListener("click", closeModal);
    $("#c-yes").addEventListener("click", onYes);
  }

  /* =====================================================================
     Backup / dados de exemplo
     ===================================================================== */
  function exportBackup() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `central-de-compras-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast("Backup exportado");
  }
  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || typeof data !== "object") throw new Error("inválido");
        state = Object.assign(emptyState(), {
          suppliers: Array.isArray(data.suppliers) ? data.suppliers : [],
          quotes: Array.isArray(data.quotes) ? data.quotes : [],
          orders: Array.isArray(data.orders) ? data.orders : [],
          seq: data.seq || { order: (data.orders || []).length },
        });
        save(); renderActive(); toast("Backup importado");
      } catch (e) { toast("Arquivo inválido"); }
    };
    reader.readAsText(file);
  }

  function seedDemo() {
    const s1 = { id: uid(), name: "Distribuidora Alfa", category: "Escritório", rating: 4, contact: "Marina", phone: "(15) 99999-1000", email: "vendas@alfa.com", payment: "30 dias", leadTime: "5", notes: "Bom em material de escritório." };
    const s2 = { id: uid(), name: "Beta Suprimentos", category: "Escritório", rating: 3, contact: "Carlos", phone: "(15) 99888-2000", email: "comercial@beta.com", payment: "À vista", leadTime: "3", notes: "" };
    const s3 = { id: uid(), name: "Gamma Indústria", category: "Matéria-prima", rating: 5, contact: "Paula", phone: "(11) 97777-3000", email: "paula@gamma.com", payment: "30/60 dias", leadTime: "10", notes: "Fornecedor principal de insumos." };
    state.suppliers.push(s1, s2, s3);

    const q1 = {
      id: uid(), title: "Papel A4 75g (resma)", category: "Escritório", unit: "cx", quantity: 10, createdAt: todayISO(),
      offers: [
        { id: uid(), supplierId: s1.id, supplierName: s1.name, price: 185, notes: "frete incluso" },
        { id: uid(), supplierId: s2.id, supplierName: s2.name, price: 172, notes: "retirar na loja" },
      ],
    };
    state.quotes.push(q1);

    state.orders.push({
      id: uid(), number: nextOrderNumber(), description: "Papel A4 75g — 10 caixas", supplierId: s2.id, supplierText: "",
      category: "Escritório", unit: "cx", quantity: 10, unitPrice: 172, total: 1720,
      requestedAt: todayISO(), expectedAt: addDays(4), status: "aprovado", requester: "Depto. Admin", notes: "Reposição mensal.",
    });
    state.orders.push({
      id: uid(), number: nextOrderNumber(), description: "Insumo plástico — 500 kg", supplierId: s3.id, supplierText: "",
      category: "Matéria-prima", unit: "kg", quantity: 500, unitPrice: 12.5, total: 6250,
      requestedAt: addDays(-6), expectedAt: addDays(-1), status: "enviado", requester: "Produção", notes: "",
    });
    save(); renderActive();
    toast("Dados de exemplo carregados");
  }
  function addDays(n) {
    const d = new Date(); d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  }

  /* =====================================================================
     Ícones (SVG inline reutilizáveis)
     ===================================================================== */
  const svg = (p) => `<svg viewBox="0 0 24 24" class="icon">${p}</svg>`;
  const ic = {
    plus: svg('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'),
    edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    trash: svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
    cart: svg('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>'),
    save: svg('<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>'),
    clock: svg('<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>'),
    supplier: svg('<path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-6h6v6"/>'),
    chart: svg('<path d="M3 3v18h18"/><rect x="7" y="10" width="3" height="8"/><rect x="12" y="6" width="3" height="12"/><rect x="17" y="13" width="3" height="5"/>'),
    trophy: svg('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M5 4H3v2a3 3 0 0 0 3 3M19 4h2v2a3 3 0 0 1-3 3"/>'),
    list: svg('<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>'),
    eye: svg('<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/>'),
    user: svg('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
    phone: svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8 9.6a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2z"/>'),
    mail: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>'),
    card: svg('<rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/>'),
    truck: svg('<rect x="1" y="3" width="15" height="13"/><path d="M16 8h4l3 3v5h-7"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>'),
    note: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>'),
    box: svg('<path d="M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.3 7 12 12 20.7 7"/><line x1="12" y1="22" x2="12" y2="12"/>'),
  };

  /* =====================================================================
     Init
     ===================================================================== */
  function init() {
    initTheme();
    document.querySelectorAll(".tab[data-tab]").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
    $("#modal-close").addEventListener("click", closeModal);
    $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });
    $("#export-btn").addEventListener("click", exportBackup);
    $("#import-btn").addEventListener("click", () => $("#import-file").click());
    $("#import-file").addEventListener("change", (e) => { if (e.target.files[0]) importBackup(e.target.files[0]); e.target.value = ""; });
    switchTab("painel");

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }
  init();
})();
