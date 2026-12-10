/* AutoPark — cliente para la API FastAPI (/vehiculos_park, /novedades_patio, /estadisticas) + API aliada (MotorTech G6) */
(() => {
  "use strict";

  // ---------- Configuración y Estado ----------
  const STORAGE_KEY = "autopark_api_url";
  const ADMIN_SESSION_KEY = "autopark_admin_key";
  const ADMIN_PASSWORD_DEFAULT = "admin2026";
  const DEFAULT_API = "https://proyecto-nube-grupo-12-1.onrender.com";
  const API_ALIADO_URL = "https://projecto-fullstack-pareja-caso-6-ir3k.onrender.com/ordenes_servicio";

  const IMAGEN_FALLBACK =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180">' +
      '<rect width="100%" height="100%" fill="#cfd1ca"/>' +
      '<text x="50%" y="50%" font-family="sans-serif" font-size="16" fill="#566170" ' +
      'text-anchor="middle" dominant-baseline="middle">Sin imagen</text></svg>'
    );

  const state = {
    tickets: [],
    novedades: [],
    stats: null,
    filter: "todos",
    query: "",
    idResult: null,
    isAdmin: false,
    adminKey: "",
  };

  // ---------- Utilidades ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const el = {
    apiUrl: $("#api-url"),
    apiStatus: $("#api-status"),
    list: $("#list"),
    search: $("#search"),
    toast: $("#toast"),
    btnAdmin: $("#btn-modo-admin"),
    statTotal: $("#stat-total"),
    statActivos: $("#stat-activos"),
    statPagados: $("#stat-pagados"),
    statOperaciones: $("#stat-operaciones"),
    selectTicketNovedad: $("#n-ticket"),
    listaNovedades: $("#lista-novedades"),
  };

  const moneda = new Intl.NumberFormat("es-CO", {
    style: "currency", currency: "COP", maximumFractionDigits: 0,
  });
  const fechaFmt = new Intl.DateTimeFormat("es-CO", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });

  const escapeHTML = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const apiBase = () => el.apiUrl.value.trim().replace(/\/+$/, "");
  const parseFecha = (iso) => new Date(iso);

  function tiempoTranscurrido(ingreso) {
    const ms = Math.max(0, Date.now() - parseFecha(ingreso).getTime());
    const min = Math.floor(ms / 60000);
    const h = Math.floor(min / 60);
    return h > 0 ? `${h} h ${min % 60} min` : `${min} min`;
  }

  function calcularCobro(t) {
    const ms = Math.max(0, Date.now() - parseFecha(t.fecha_ingreso).getTime());
    const horas = Math.max(1, Math.ceil(ms / 3_600_000));
    return { horas, total: horas * t.tarifa_hora };
  }

  let toastTimer;
  function mostrarAviso(msg, esError = false) {
    el.toast.textContent = msg;
    el.toast.classList.toggle("error", esError);
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.toast.hidden = true), 3500);
  }

  function mostrarError(node, msg) {
    node.textContent = msg;
    node.hidden = !msg;
  }

  // ---------- Control de Acceso Visual (Modo Público vs Modo Gestión) ----------
  function aplicarModoAcceso() {
    document.body.classList.toggle("modo-admin", state.isAdmin);
    document.body.classList.toggle("modo-publico", !state.isAdmin);

    el.btnAdmin.textContent = state.isAdmin
      ? "Cerrar Modo Gestión"
      : "Modo Gestión / Admin";
    el.btnAdmin.classList.toggle("is-active", state.isAdmin);

    render();
  }

  const dlgAdmin = $("#dlg-admin");
  const formAdmin = $("#form-admin");

  el.btnAdmin.addEventListener("click", () => {
    if (state.isAdmin) {
      state.isAdmin = false;
      state.adminKey = "";
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      aplicarModoAcceso();
      mostrarAviso("Modo Gestión cerrado. Vista pública activa.");
      return;
    }
    formAdmin.reset();
    mostrarError($("#admin-error"), "");
    dlgAdmin.showModal();
    setTimeout(() => $("#admin-password").focus(), 50);
  });

  formAdmin.addEventListener("submit", (e) => {
    e.preventDefault();
    const errNode = $("#admin-error");
    const clave = $("#admin-password").value.trim();

    if (clave !== ADMIN_PASSWORD_DEFAULT) {
      mostrarError(errNode, "Contraseña incorrecta. Verifica la clave de administrador.");
      return;
    }

    state.isAdmin = true;
    state.adminKey = clave;
    sessionStorage.setItem(ADMIN_SESSION_KEY, clave);
    dlgAdmin.close();
    aplicarModoAcceso();
    cargarDatosAdmin();
    mostrarAviso("Modo Gestión / Admin desbloqueado.");
  });

  // Restaurar sesión de admin si estaba activa en la pestaña
  const savedAdminKey = sessionStorage.getItem(ADMIN_SESSION_KEY);
  if (savedAdminKey === ADMIN_PASSWORD_DEFAULT) {
    state.isAdmin = true;
    state.adminKey = savedAdminKey;
  }

  // ---------- Vista previa de URL https:// ----------
  function esUrlHttpsValida(url) {
    if (!url) return false;
    const limpio = url.trim();
    return limpio.toLowerCase().startsWith("https://") && !limpio.includes(" ") && limpio.length >= 10;
  }

  function vincularVistaPreviaUrl(prefix) {
    const input = $(`#${prefix}-imagen-url`);
    const box = $(`#${prefix}-preview-box`);
    const img = $(`#${prefix}-preview-img`);
    const clearBtn = $(`#${prefix}-clear-img`);

    const refrescar = () => {
      const val = input.value.trim();
      if (esUrlHttpsValida(val)) {
        img.src = val;
        box.hidden = false;
      } else {
        img.removeAttribute("src");
        box.hidden = true;
      }
    };

    img.addEventListener("error", () => {
      img.src = IMAGEN_FALLBACK;
    });

    input.addEventListener("input", refrescar);
    clearBtn.addEventListener("click", () => {
      input.value = "";
      refrescar();
    });

    return refrescar;
  }

  const refrescarPreviewCrear = vincularVistaPreviaUrl("c");
  const refrescarPreviewEditar = vincularVistaPreviaUrl("e");

  // ---------- Capa de API ----------
  function formatearDetalle(detail) {
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((e) => `${(e.loc || []).slice(1).join(".") || "dato"}: ${e.msg}`)
        .join(" · ");
    }
    return "Error desconocido.";
  }

  async function api(path, options = {}) {
    let res;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);

    const headers = {
      "Content-Type": "application/json",
      ...(state.adminKey ? { "X-Admin-Key": state.adminKey } : {}),
      ...(options.headers || {}),
    };

    try {
      res = await fetch(apiBase() + path, {
        ...options,
        headers,
        signal: ctrl.signal,
      });
    } catch (err) {
      if (err.name === "AbortError") {
        throw new Error("La API tardó demasiado en responder. Verifica que Render y MongoDB estén activos.");
      }
      throw new Error(`No se pudo conectar con la API en ${apiBase()}.`);
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      let msg = `Error ${res.status}`;
      try {
        const body = await res.json();
        msg = formatearDetalle(body.detail);
      } catch { /* respuesta sin JSON */ }
      throw new Error(msg);
    }
    return res.json();
  }

  const normalizar = (t) => ({ ...t, id: t.id ?? t._id });

  // Colección 1: /vehiculos_park
  const apiListar = async () => (await api("/vehiculos_park")).map(normalizar);
  const apiObtener = async (id) => normalizar(await api(`/vehiculos_park/${id}`));
  const apiCrear = async (data) =>
    normalizar(await api("/vehiculos_park", { method: "POST", body: JSON.stringify(data) }));
  const apiActualizar = async (id, data) =>
    normalizar(await api(`/vehiculos_park/${id}`, { method: "PUT", body: JSON.stringify(data) }));
  const apiEliminar = (id) => api(`/vehiculos_park/${id}`, { method: "DELETE" });

  // Colección 2: /novedades_patio y Analítica: /estadisticas
  const apiListarNovedades = async () => (await api("/novedades_patio")).map(normalizar);
  const apiCrearNovedad = async (data) =>
    normalizar(await api("/novedades_patio", { method: "POST", body: JSON.stringify(data) }));
  const apiEstadisticas = async () => api("/estadisticas");

  // ---------- Carga y render ----------
  async function cargarTickets() {
    el.list.innerHTML = `<div class="loading">Cargando vehículos…</div>`;
    try {
      state.tickets = await apiListar();
      setEstadoApi(true);
    } catch (err) {
      state.tickets = [];
      setEstadoApi(false);
      el.list.innerHTML = `<div class="empty"><strong>No hay conexión con la API</strong>${escapeHTML(err.message)}</div>`;
      actualizarEstadisticas();
      return;
    }

    poblarSelectTickets();
    if (state.isAdmin) {
      await cargarDatosAdmin();
    }
    render();
  }

  async function cargarDatosAdmin() {
    if (!state.isAdmin) return;
    try {
      const [stats, novedades] = await Promise.all([
        apiEstadisticas(),
        apiListarNovedades(),
      ]);
      state.stats = stats;
      state.novedades = novedades;
      actualizarEstadisticas();
      renderNovedades();
    } catch (err) {
      console.warn("No se pudieron cargar estadísticas o novedades:", err.message);
    }
  }

  function poblarSelectTickets() {
    if (!el.selectTicketNovedad) return;
    const seleccionadoPrevio = el.selectTicketNovedad.value;
    const opciones = state.tickets.map(
      (t) => `<option value="${escapeHTML(t.id)}">${escapeHTML(t.placa)} · ${escapeHTML(t.tipo_vehiculo)}</option>`
    );
    el.selectTicketNovedad.innerHTML =
      `<option value="">Selecciona un vehículo...</option>` + opciones.join("");
    if (seleccionadoPrevio) {
      el.selectTicketNovedad.value = seleccionadoPrevio;
    }
  }

  function renderNovedades() {
    if (!el.listaNovedades) return;
    if (!state.novedades.length) {
      el.listaNovedades.innerHTML = `<li class="novedad-empty">Sin novedades registradas.</li>`;
      return;
    }
    el.listaNovedades.innerHTML = state.novedades
      .slice(0, 5)
      .map(
        (n) => `
        <li class="novedad-item">
          <strong>${escapeHTML(n.placa || n.ticket_id)}</strong>
          <span>${escapeHTML(n.observacion)}</span>
          <small>${fechaFmt.format(parseFecha(n.hora_reporte))}</small>
        </li>`
      )
      .join("");
  }

  function setEstadoApi(ok) {
    el.apiStatus.textContent = ok ? "Conectado" : "Sin conexión";
    el.apiStatus.className = "api-status " + (ok ? "ok" : "fail");
  }

  function ticketsVisibles() {
    if (state.idResult) return [state.idResult];

    const q = state.query.trim().toUpperCase();
    return state.tickets
      .filter((t) => {
        if (state.filter === "activos") return !t.pagado;
        if (state.filter === "pagados") return t.pagado;
        return true;
      })
      .filter((t) => !q || t.placa.toUpperCase().includes(q))
      .sort((a, b) => Number(a.pagado) - Number(b.pagado) || parseFecha(b.fecha_ingreso) - parseFecha(a.fecha_ingreso));
  }

  function actualizarEstadisticas() {
    if (state.stats) {
      el.statTotal.textContent = state.stats.total_catalogo;
      el.statActivos.textContent = state.stats.activos_disponibles;
      el.statPagados.textContent = state.stats.inactivos_agotados;
      el.statOperaciones.textContent = state.stats.total_operaciones;
      return;
    }
    const activos = state.tickets.filter((t) => !t.pagado).length;
    el.statTotal.textContent = state.tickets.length;
    el.statActivos.textContent = activos;
    el.statPagados.textContent = state.tickets.length - activos;
    el.statOperaciones.textContent = state.novedades.length;
  }

  function ticketHTML(t) {
    const cobro = calcularCobro(t);
    const montoHTML = t.pagado
      ? `<strong>Pagado</strong><span>${moneda.format(t.tarifa_hora)} por hora</span>`
      : `<strong>${moneda.format(cobro.total)}</strong><span>${cobro.horas} h cobrada${cobro.horas > 1 ? "s" : ""} hasta ahora</span>`;

    const accionesEstado = t.pagado
      ? `<button class="btn btn-ghost btn-sm" data-action="reabrir">Reabrir</button>`
      : `<button class="btn btn-paid btn-sm" data-action="liquidar">Liquidar</button>`;

    const accionesAdminHTML = state.isAdmin
      ? `
        <div class="row-actions">
          ${accionesEstado}
          <button class="btn btn-ghost btn-sm" data-action="editar">Editar</button>
          <button class="btn btn-link-danger btn-sm" data-action="eliminar">Eliminar</button>
        </div>`
      : "";

    const urlImg = t.imagen_url || IMAGEN_FALLBACK;
    const fotoHTML = `<img class="vehicle-thumb" src="${escapeHTML(urlImg)}" alt="Foto de ${escapeHTML(t.placa)}" data-action="ver-foto" title="Clic para ampliar" onerror="this.onerror=null;this.src='${IMAGEN_FALLBACK}'">`;

    return `
      <article class="ticket ${t.pagado ? "is-paid" : ""}" data-id="${escapeHTML(t.id)}">
        <div class="ticket-id">
          <span class="plate">${escapeHTML(t.placa)}</span>
          <span class="vehicle-type">${escapeHTML(t.tipo_vehiculo)}</span>
          ${fotoHTML}
        </div>
        <dl class="ticket-info">
          <div><dt>Ingreso</dt><dd>${fechaFmt.format(parseFecha(t.fecha_ingreso))}</dd></div>
          <div><dt>${t.pagado ? "Ticket" : "Tiempo dentro"}</dt><dd>${t.pagado ? "Liquidado" : tiempoTranscurrido(t.fecha_ingreso)}</dd></div>
          <div><dt>Tarifa</dt><dd>${moneda.format(t.tarifa_hora)} / h</dd></div>
        </dl>
        <div class="ticket-side">
          <div>
            <span class="badge">${t.pagado ? "Liquidado" : "En parqueadero"}</span>
            <div class="amount">${montoHTML}</div>
          </div>
          ${accionesAdminHTML}
        </div>
      </article>`;
  }

  function render() {
    actualizarEstadisticas();
    const visibles = ticketsVisibles();

    if (visibles.length === 0) {
      const hayFiltro = state.query || state.filter !== "todos";
      el.list.innerHTML = hayFiltro
        ? `<div class="empty"><strong>Sin resultados</strong>Prueba con otra placa o cambia el filtro.</div>`
        : `<div class="empty"><strong>El parqueadero está vacío</strong>${state.isAdmin ? "Registra el primer ingreso en el formulario." : "Aún no hay vehículos registrados."}</div>`;
      return;
    }
    el.list.innerHTML = visibles.map(ticketHTML).join("");
  }

  const buscarTicket = (id) =>
    state.tickets.find((t) => t.id === id) || (state.idResult && state.idResult.id === id ? state.idResult : null);

  // ---------- Crear Colección 1 (/vehiculos_park) ----------
  $("#form-create").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.isAdmin) return;

    const form = e.currentTarget;
    const errNode = $("#create-error");
    mostrarError(errNode, "");

    const data = leerFormulario(
      form.elements.placa,
      form.elements.tipo_vehiculo,
      form.elements.tarifa_hora,
      form.elements.imagen_url
    );
    const problema = validar(data);
    if (problema) return mostrarError(errNode, problema);

    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    try {
      const creado = await apiCrear(data);
      form.reset();
      refrescarPreviewCrear();
      mostrarAviso(`Ingreso registrado: ${creado.placa}`);
      await cargarTickets();
    } catch (err) {
      mostrarError(errNode, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  function leerFormulario(placa, tipo, tarifa, imagenUrl) {
    return {
      placa: placa.value.trim().toUpperCase(),
      tipo_vehiculo: tipo.value.trim(),
      tarifa_hora: Number(tarifa.value),
      imagen_url: imagenUrl.value.trim(),
    };
  }

  function validar(d) {
    if (d.placa.length < 5 || d.placa.length > 8) return "La placa debe tener entre 5 y 8 caracteres.";
    if (d.tipo_vehiculo.length < 2 || d.tipo_vehiculo.length > 50) return "El tipo de vehículo debe tener entre 2 y 50 caracteres.";
    if (!(d.tarifa_hora > 0)) return "La tarifa por hora debe ser mayor que 0.";
    if (!esUrlHttpsValida(d.imagen_url)) return "El enlace de imagen debe ser una URL pública válida que empiece por https://";
    return "";
  }

  // ---------- Crear Colección 2 (/novedades_patio) ----------
  $("#form-novedad").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.isAdmin) return;

    const form = e.currentTarget;
    const errNode = $("#novedad-error");
    mostrarError(errNode, "");

    const ticket_id = $("#n-ticket").value.trim();
    const observacion = $("#n-observacion").value.trim();

    if (!ticket_id) return mostrarError(errNode, "Selecciona un vehículo de la lista.");
    if (observacion.length < 2) return mostrarError(errNode, "La observación debe tener al menos 2 caracteres.");

    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    try {
      await apiCrearNovedad({ ticket_id, observacion });
      form.reset();
      mostrarAviso("Novedad registrada correctamente");
      await cargarDatosAdmin();
    } catch (err) {
      mostrarError(errNode, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Acciones de cada ticket ----------
  el.list.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const id = btn.closest(".ticket").dataset.id;
    const ticket = buscarTicket(id);
    if (!ticket) return;

    const action = btn.dataset.action;
    if (action === "ver-foto") {
      abrirFoto(ticket);
      return;
    }

    if (!state.isAdmin) return;

    const accionesAdmin = {
      liquidar: abrirLiquidar,
      reabrir: abrirReabrir,
      editar: abrirEditar,
      eliminar: abrirEliminar,
    };
    accionesAdmin[action]?.(ticket);
  });

  function abrirFoto(t) {
    const url = t.imagen_url || IMAGEN_FALLBACK;
    $("#photo-title").textContent = `${t.tipo_vehiculo} · ${t.placa}`;
    const fullImg = $("#photo-full");
    fullImg.onerror = () => {
      fullImg.onerror = null;
      fullImg.src = IMAGEN_FALLBACK;
    };
    fullImg.src = url;
    $("#dlg-photo").showModal();
  }

  // ---------- Diálogo de confirmación ----------
  const dlgConfirm = $("#dlg-confirm");
  const confirmOk = $("#confirm-ok");
  let confirmHandler = null;

  function pedirConfirmacion({ titulo, cuerpo, boton, claseBoton, alConfirmar }) {
    $("#confirm-title").textContent = titulo;
    $("#confirm-body").innerHTML = cuerpo;
    mostrarError($("#confirm-error"), "");
    confirmOk.textContent = boton;
    confirmOk.className = `btn ${claseBoton}`;
    confirmHandler = alConfirmar;
    dlgConfirm.showModal();
  }

  confirmOk.addEventListener("click", async () => {
    confirmOk.disabled = true;
    try {
      await confirmHandler();
      dlgConfirm.close();
    } catch (err) {
      mostrarError($("#confirm-error"), err.message);
    } finally {
      confirmOk.disabled = false;
    }
  });

  function abrirLiquidar(t) {
    const { horas, total } = calcularCobro(t);
    pedirConfirmacion({
      titulo: "Liquidar ticket",
      cuerpo: `
        <dl class="summary">
          <dt>Placa</dt><dd>${escapeHTML(t.placa)}</dd>
          <dt>Ingreso</dt><dd>${fechaFmt.format(parseFecha(t.fecha_ingreso))}</dd>
          <dt>Tiempo dentro</dt><dd>${tiempoTranscurrido(t.fecha_ingreso)}</dd>
          <dt>Horas cobradas</dt><dd>${horas} × ${moneda.format(t.tarifa_hora)}</dd>
          <div class="total"><dt>Total</dt><dd>${moneda.format(total)}</dd></div>
        </dl>`,
      boton: "Cobrar y liquidar",
      claseBoton: "btn-paid",
      alConfirmar: async () => {
        await apiActualizar(t.id, { pagado: true });
        mostrarAviso(`Ticket ${t.placa} liquidado: ${moneda.format(total)}`);
        await refrescarDespuesDeCambio();
      },
    });
  }

  function abrirReabrir(t) {
    pedirConfirmacion({
      titulo: "Reabrir ticket",
      cuerpo: `<p>El ticket de <strong>${escapeHTML(t.placa)}</strong> volverá a estar en el parqueadero. La hora de ingreso original se conserva.</p>`,
      boton: "Reabrir ticket",
      claseBoton: "btn-primary",
      alConfirmar: async () => {
        await apiActualizar(t.id, { pagado: false });
        mostrarAviso(`Ticket ${t.placa} reabierto`);
        await refrescarDespuesDeCambio();
      },
    });
  }

  function abrirEliminar(t) {
    pedirConfirmacion({
      titulo: "Eliminar ticket",
      cuerpo: `<p>Se borrará el ticket de <strong>${escapeHTML(t.placa)}</strong> y sus novedades asociadas. Esta acción no se puede deshacer.</p>`,
      boton: "Eliminar ticket",
      claseBoton: "btn-danger",
      alConfirmar: async () => {
        await apiEliminar(t.id);
        mostrarAviso(`Ticket ${t.placa} eliminado`);
        await refrescarDespuesDeCambio();
      },
    });
  }

  async function refrescarDespuesDeCambio() {
    limpiarBusquedaPorId();
    await cargarTickets();
  }

  // ---------- Editar ----------
  const dlgEdit = $("#dlg-edit");
  const formEdit = $("#form-edit");

  function abrirEditar(t) {
    $("#e-id").value = t.id;
    $("#e-placa").value = t.placa;
    $("#e-tipo").value = t.tipo_vehiculo;
    $("#e-tarifa").value = t.tarifa_hora;
    $("#e-imagen-url").value = t.imagen_url || "";
    $("#e-pagado").checked = t.pagado;
    refrescarPreviewEditar();
    mostrarError($("#edit-error"), "");
    dlgEdit.showModal();
  }

  formEdit.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.isAdmin) return;

    const errNode = $("#edit-error");
    mostrarError(errNode, "");

    const data = leerFormulario(
      $("#e-placa"),
      $("#e-tipo"),
      $("#e-tarifa"),
      $("#e-imagen-url")
    );
    data.pagado = $("#e-pagado").checked;
    const problema = validar(data);
    if (problema) return mostrarError(errNode, problema);

    const btn = $("button[type=submit]", formEdit);
    btn.disabled = true;
    try {
      await apiActualizar($("#e-id").value, data);
      dlgEdit.close();
      mostrarAviso("Cambios guardados");
      await refrescarDespuesDeCambio();
    } catch (err) {
      mostrarError(errNode, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Cerrar diálogos
  $$("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

  // Autoformato de placa en mayúsculas
  $$(".plate-input").forEach((input) =>
    input.addEventListener("input", () => {
      const pos = input.selectionStart;
      input.value = input.value.toUpperCase();
      input.setSelectionRange(pos, pos);
    })
  );

  // ---------- Filtros y búsqueda ----------
  $$(".tab").forEach((tab) =>
    tab.addEventListener("click", () => {
      state.filter = tab.dataset.filter;
      $$(".tab").forEach((t) => {
        const activo = t === tab;
        t.classList.toggle("is-active", activo);
        t.setAttribute("aria-selected", activo);
      });
      render();
    })
  );

  const ES_OBJECT_ID = /^[0-9a-f]{24}$/i;
  let busquedaTimer;

  function limpiarBusquedaPorId() {
    state.idResult = null;
  }

  el.search.addEventListener("input", () => {
    clearTimeout(busquedaTimer);
    busquedaTimer = setTimeout(async () => {
      const valor = el.search.value.trim();
      state.query = valor;
      limpiarBusquedaPorId();

      if (ES_OBJECT_ID.test(valor)) {
        try {
          state.idResult = await apiObtener(valor);
        } catch (err) {
          mostrarAviso(err.message, true);
        }
      }
      render();
    }, 250);
  });

  $("#btn-refresh").addEventListener("click", cargarTickets);

  // ---------- URL de la API ----------
  el.apiUrl.value = localStorage.getItem(STORAGE_KEY) || DEFAULT_API;
  el.apiUrl.addEventListener("change", () => {
    localStorage.setItem(STORAGE_KEY, apiBase());
    cargarTickets();
  });

  // =========================================================================
  // CONSUMO DE API EXTERNA (INTEROPERABILIDAD ENTRE SERVICIOS)
  // Aliado: Taller Automotriz "MotorTech" (G6) -> GET /ordenes_servicio
  // =========================================================================
  async function cargarServiciosAliados() {
    const contenedorAliados = document.getElementById("contenedor-aliados");
    const estadoAliados = document.getElementById("estado-aliados");

    if (!contenedorAliados || !estadoAliados) return;

    estadoAliados.style.display = "block";
    estadoAliados.textContent = "Consultando catálogo en vivo del servidor aliado...";
    contenedorAliados.innerHTML = "";

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);

    try {
      const respuesta = await fetch(API_ALIADO_URL, { signal: ctrl.signal });

      if (!respuesta.ok) {
        throw new Error(`El servidor aliado respondió con estado HTTP ${respuesta.status}`);
      }

      const datosExternos = await respuesta.json();

      if (!Array.isArray(datosExternos) || datosExternos.length === 0) {
        estadoAliados.textContent = "El servicio aliado está en línea, pero aún no tiene registros publicados.";
        return;
      }

      estadoAliados.style.display = "none";

      datosExternos.slice(0, 4).forEach((item) => {
        const placa  = item.placa || "Sin placa";
        const modelo = item.vehiculo_modelo || "Modelo no especificado";
        const falla  = item.falla_reportada || "";
        const imagen = item.imagen_url || IMAGEN_FALLBACK;
        const estado = item.reparado === true ? "Reparado" : item.reparado === false ? "En reparación" : "";

        const tarjeta = document.createElement("article");
        tarjeta.className = "card tarjeta-aliada";
        tarjeta.innerHTML = `
          <span class="etiqueta-origen">Aliado Externo</span>
          <img src="${escapeHTML(imagen)}" alt="${escapeHTML(placa)}" class="card-img">
          <div class="card-body">
            <h3>Placa: ${escapeHTML(placa)}</h3>
            <p>${escapeHTML(modelo)}</p>
            ${falla ? `<p><strong>Falla reportada:</strong> ${escapeHTML(falla)}</p>` : ""}
            ${estado ? `<p><strong>Estado:</strong> ${estado}</p>` : ""}
          </div>
        `;
        tarjeta.querySelector("img").addEventListener("error", (ev) => {
          ev.target.src = IMAGEN_FALLBACK;
        }, { once: true });

        contenedorAliados.appendChild(tarjeta);
      });

    } catch (error) {
      console.error("Error de interoperabilidad con API aliada:", error);
      const detalle = error.name === "AbortError"
        ? "El servidor aliado tardó demasiado en responder."
        : error.message;
      estadoAliados.style.display = "block";
      estadoAliados.innerHTML = `
        No fue posible cargar los servicios aliados en este momento
        (el servidor externo puede estar iniciando).
        <br><small>Detalle técnico: ${escapeHTML(detalle)}</small>
      `;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- Inicio ----------
  aplicarModoAcceso();
  cargarTickets();
  cargarServiciosAliados();

  const btnRecargarAliados = document.getElementById("btn-recargar-aliados");
  if (btnRecargarAliados) {
    btnRecargarAliados.addEventListener("click", cargarServiciosAliados);
  }

  setInterval(() => { if (state.tickets.length) render(); }, 60_000);
})();