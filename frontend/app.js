/* AutoPark — cliente para la API FastAPI (/tickets) + consumo de API aliada (MotorTech G6) */
(() => {
  "use strict";

  // ---------- Estado ----------
  const STORAGE_KEY = "autopark_api_url";
  const DEFAULT_API = "https://proyecto-nube-grupo-12-1.onrender.com";
  const API_ALIADO_URL = "https://projecto-fullstack-pareja-caso-6-ir3k.onrender.com/ordenes_servicio";

  const state = {
    tickets: [],
    filter: "todos",
    query: "",
    idResult: null, // resultado de GET /tickets/{id}
    createImage: null, // imagen en Base64 para el formulario de creación
    editImage: null,   // imagen en Base64 para el formulario de edición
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
    statActivos: $("#stat-activos"),
    statPagados: $("#stat-pagados"),
    statCobrar: $("#stat-cobrar"),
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

  // ---------- Procesamiento de imagen del vehículo ----------
  // Redimensiona la foto a un máximo de 600px y la convierte a JPEG Base64 ligero
  function procesarImagen(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve(null);
      if (!file.type.startsWith("image/")) {
        return reject(new Error("El archivo seleccionado no es una imagen válida."));
      }

      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const MAX_W = 600;
          const scale = Math.min(1, MAX_W / img.width);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);

          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.78));
        };
        img.onerror = () => reject(new Error("No se pudo leer la imagen."));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error("Error al cargar el archivo."));
      reader.readAsDataURL(file);
    });
  }

  function actualizarVistaPrevia(prefix, dataUrl) {
    const box = $(`#${prefix}-preview-box`);
    const img = $(`#${prefix}-preview-img`);
    if (dataUrl) {
      img.src = dataUrl;
      box.hidden = false;
    } else {
      img.removeAttribute("src");
      box.hidden = true;
    }
  }

  // Input de imagen en Crear
  $("#c-imagen").addEventListener("change", async (e) => {
    const errNode = $("#create-error");
    mostrarError(errNode, "");
    try {
      state.createImage = await procesarImagen(e.target.files[0]);
      actualizarVistaPrevia("c", state.createImage);
    } catch (err) {
      e.target.value = "";
      state.createImage = null;
      actualizarVistaPrevia("c", null);
      mostrarError(errNode, err.message);
    }
  });

  $("#c-clear-img").addEventListener("click", () => {
    $("#c-imagen").value = "";
    state.createImage = null;
    actualizarVistaPrevia("c", null);
  });

  // Input de imagen en Editar
  $("#e-imagen").addEventListener("change", async (e) => {
    const errNode = $("#edit-error");
    mostrarError(errNode, "");
    try {
      state.editImage = await procesarImagen(e.target.files[0]);
      actualizarVistaPrevia("e", state.editImage);
    } catch (err) {
      e.target.value = "";
      mostrarError(errNode, err.message);
    }
  });

  $("#e-clear-img").addEventListener("click", () => {
    $("#e-imagen").value = "";
    state.editImage = null;
    actualizarVistaPrevia("e", null);
  });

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
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      res = await fetch(apiBase() + path, {
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        ...options,
      });
    } catch (err) {
      if (err.name === "AbortError") {
        throw new Error("La API tardó demasiado en responder. Verifica que MongoDB esté encendido.");
      }
      throw new Error(`No se pudo conectar con la API en ${apiBase()}. Verifica que uvicorn y MongoDB estén corriendo.`);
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

  const apiListar = async () => (await api("/tickets")).map(normalizar);
  const apiObtener = async (id) => normalizar(await api(`/tickets/${id}`));
  const apiCrear = async (data) => normalizar(await api("/tickets", { method: "POST", body: JSON.stringify(data) }));
  const apiActualizar = async (id, data) => normalizar(await api(`/tickets/${id}`, { method: "PUT", body: JSON.stringify(data) }));
  const apiEliminar = (id) => api(`/tickets/${id}`, { method: "DELETE" });

  // ---------- Carga y render ----------
  async function cargarTickets() {
    el.list.innerHTML = `<div class="loading">Cargando tickets…</div>`;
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
    render();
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
    const activos = state.tickets.filter((t) => !t.pagado);
    el.statActivos.textContent = activos.length;
    el.statPagados.textContent = state.tickets.length - activos.length;
    el.statCobrar.textContent = moneda.format(activos.reduce((s, t) => s + calcularCobro(t).total, 0));
  }

  function ticketHTML(t) {
    const cobro = calcularCobro(t);
    const montoHTML = t.pagado
      ? `<strong>Pagado</strong><span>${moneda.format(t.tarifa_hora)} por hora</span>`
      : `<strong>${moneda.format(cobro.total)}</strong><span>${cobro.horas} h cobrada${cobro.horas > 1 ? "s" : ""} hasta ahora</span>`;

    const acciones = t.pagado
      ? `<button class="btn btn-ghost btn-sm" data-action="reabrir">Reabrir</button>`
      : `<button class="btn btn-paid btn-sm" data-action="liquidar">Liquidar</button>`;

    const fotoHTML = t.imagen
      ? `<img class="vehicle-thumb" src="${escapeHTML(t.imagen)}" alt="Foto de ${escapeHTML(t.placa)}" data-action="ver-foto" title="Clic para ampliar">`
      : "";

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
          <div class="row-actions">
            ${acciones}
            <button class="btn btn-ghost btn-sm" data-action="editar">Editar</button>
            <button class="btn btn-link-danger btn-sm" data-action="eliminar">Eliminar</button>
          </div>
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
        : `<div class="empty"><strong>El parqueadero está vacío</strong>Registra el primer ingreso en el formulario.</div>`;
      return;
    }
    el.list.innerHTML = visibles.map(ticketHTML).join("");
  }

  const buscarTicket = (id) =>
    state.tickets.find((t) => t.id === id) || (state.idResult && state.idResult.id === id ? state.idResult : null);

  // ---------- Crear ----------
  $("#form-create").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const errNode = $("#create-error");
    mostrarError(errNode, "");

    const data = leerFormulario(form.elements.placa, form.elements.tipo_vehiculo, form.elements.tarifa_hora, state.createImage);
    const problema = validar(data);
    if (problema) return mostrarError(errNode, problema);

    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    try {
      const creado = await apiCrear(data);
      form.reset();
      state.createImage = null;
      actualizarVistaPrevia("c", null);
      mostrarAviso(`Ingreso registrado: ${creado.placa}`);
      await cargarTickets();
    } catch (err) {
      mostrarError(errNode, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  function leerFormulario(placa, tipo, tarifa, imagen) {
    return {
      placa: placa.value.trim().toUpperCase(),
      tipo_vehiculo: tipo.value.trim(),
      tarifa_hora: Number(tarifa.value),
      imagen: imagen || null,
    };
  }

  function validar(d) {
    if (d.placa.length < 5 || d.placa.length > 8) return "La placa debe tener entre 5 y 8 caracteres.";
    if (d.tipo_vehiculo.length < 3 || d.tipo_vehiculo.length > 50) return "El tipo de vehículo debe tener entre 3 y 50 caracteres.";
    if (!(d.tarifa_hora > 0)) return "La tarifa por hora debe ser mayor que 0.";
    return "";
  }

  // ---------- Acciones de cada ticket ----------
  el.list.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const id = btn.closest(".ticket").dataset.id;
    const ticket = buscarTicket(id);
    if (!ticket) return;

    const acciones = {
      liquidar: abrirLiquidar,
      reabrir: abrirReabrir,
      editar: abrirEditar,
      eliminar: abrirEliminar,
      "ver-foto": abrirFoto,
    };
    acciones[btn.dataset.action]?.(ticket);
  });

  function abrirFoto(t) {
    if (!t.imagen) return;
    $("#photo-title").textContent = `${t.tipo_vehiculo} · ${t.placa}`;
    $("#photo-full").src = t.imagen;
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
      cuerpo: `<p>Se borrará el ticket de <strong>${escapeHTML(t.placa)}</strong> de la base de datos. Esta acción no se puede deshacer.</p>`,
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
    state.tickets = await apiListar();
    render();
  }

  // ---------- Editar ----------
  const dlgEdit = $("#dlg-edit");
  const formEdit = $("#form-edit");

  function abrirEditar(t) {
    $("#e-id").value = t.id;
    $("#e-placa").value = t.placa;
    $("#e-tipo").value = t.tipo_vehiculo;
    $("#e-tarifa").value = t.tarifa_hora;
    $("#e-pagado").checked = t.pagado;
    $("#e-imagen").value = "";
    state.editImage = t.imagen || null;
    actualizarVistaPrevia("e", state.editImage);
    mostrarError($("#edit-error"), "");
    dlgEdit.showModal();
  }

  formEdit.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errNode = $("#edit-error");
    mostrarError(errNode, "");

    const data = leerFormulario($("#e-placa"), $("#e-tipo"), $("#e-tarifa"), state.editImage);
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
  // Llaves JSON: placa, vehiculo_modelo, falla_reportada, reparado, imagen_url
  // =========================================================================
  const IMAGEN_FALLBACK =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180">' +
      '<rect width="100%" height="100%" fill="lightgray"/>' +
      '<text x="50%" y="50%" font-family="sans-serif" font-size="16" fill="gray" ' +
      'text-anchor="middle" dominant-baseline="middle">Sin imagen</text></svg>'
    );

  async function cargarServiciosAliados() {
    const contenedorAliados = document.getElementById("contenedor-aliados");
    const estadoAliados = document.getElementById("estado-aliados");

    if (!contenedorAliados || !estadoAliados) return;

    estadoAliados.style.display = "block";
    estadoAliados.textContent = "Consultando catálogo en vivo del servidor aliado...";
    contenedorAliados.innerHTML = "";

    // Render (plan gratis) puede tardar ~50 s en despertar: damos hasta 60 s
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

      // Máximo 4 registros del aliado en la vitrina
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
        // Si la imagen del aliado falla, se muestra el marcador local
        tarjeta.querySelector("img").addEventListener("error", (ev) => {
          ev.target.src = IMAGEN_FALLBACK;
        }, { once: true });

        contenedorAliados.appendChild(tarjeta);
      });

    } catch (error) {
      // Aislamiento de fallos: si el servidor externo falla, la app propia NO se rompe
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
  cargarTickets();
  cargarServiciosAliados();

  const btnRecargarAliados = document.getElementById("btn-recargar-aliados");
  if (btnRecargarAliados) {
    btnRecargarAliados.addEventListener("click", cargarServiciosAliados);
  }

  setInterval(() => { if (state.tickets.length) render(); }, 60_000);
})();