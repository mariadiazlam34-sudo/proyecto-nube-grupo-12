// URL base del backend FastAPI (uvicorn main:app --reload)
const API_URL = "http://127.0.0.1:8000/tickets";

const form = document.getElementById("form-ticket");
const inputPlaca = document.getElementById("placa");
const inputTipo = document.getElementById("tipo");
const inputTarifa = document.getElementById("tarifa");
const formError = document.getElementById("form-error");
const lista = document.getElementById("lista");
const loading = document.getElementById("loading");
const errorBox = document.getElementById("error");
const buscar = document.getElementById("buscar");

let tickets = [];
let filtro = "activos";

document.addEventListener("DOMContentLoaded", obtenerTickets);
form.addEventListener("submit", crearTicket);
buscar.addEventListener("input", renderizar);
inputPlaca.addEventListener("input", () => (inputPlaca.value = inputPlaca.value.toUpperCase()));

document.querySelectorAll(".tab").forEach((tab) =>
    tab.addEventListener("click", () => {
        document.querySelector(".tab.active").classList.remove("active");
        tab.classList.add("active");
        filtro = tab.dataset.filtro;
        renderizar();
    })
);

// Un solo listener para los botones de cada ticket
lista.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-accion]");
    if (!btn) return;
    const { accion, id } = btn.dataset;
    if (accion === "pagar") cambiarEstado(id, true);
    if (accion === "reabrir") cambiarEstado(id, false);
    if (accion === "borrar") eliminarTicket(id);
});

// Convierte errores de FastAPI (400 con texto, 422 con lista) en un mensaje legible
async function leerError(respuesta) {
    try {
        const data = await respuesta.json();
        if (typeof data.detail === "string") return data.detail;
        if (Array.isArray(data.detail)) {
            return data.detail.map((d) => `${d.loc.slice(1).join(".")}: ${d.msg}`).join(" | ");
        }
    } catch (_) {}
    return `Error ${respuesta.status}`;
}

// ---------- READ: GET /tickets ----------
async function obtenerTickets() {
    loading.classList.remove("hidden");
    errorBox.classList.add("hidden");
    try {
        const respuesta = await fetch(API_URL);
        if (!respuesta.ok) throw new Error(await leerError(respuesta));
        tickets = await respuesta.json();
        renderizar();
    } catch (error) {
        errorBox.textContent = "No se pudo conectar con la API. Verifica que el servidor esté corriendo en 127.0.0.1:8000.";
        errorBox.classList.remove("hidden");
        console.error(error);
    } finally {
        loading.classList.add("hidden");
    }
}

// ---------- CREATE: POST /tickets ----------
async function crearTicket(e) {
    e.preventDefault();
    formError.classList.add("hidden");
    const boton = form.querySelector("button[type=submit]");
    boton.disabled = true;

    const nuevo = {
        placa: inputPlaca.value.trim().toUpperCase(),
        tipo_vehiculo: inputTipo.value,
        tarifa_hora: parseFloat(inputTarifa.value),
        pagado: false,
    };

    try {
        const respuesta = await fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(nuevo),
        });
        if (!respuesta.ok) throw new Error(await leerError(respuesta));
        form.reset();
        mostrarToast(`Ingreso registrado: ${nuevo.placa}`);
        await obtenerTickets();
    } catch (error) {
        formError.textContent = error.message;
        formError.classList.remove("hidden");
    } finally {
        boton.disabled = false;
    }
}

// ---------- UPDATE: PUT /tickets/{id} ----------
async function cambiarEstado(id, pagado) {
    try {
        const respuesta = await fetch(`${API_URL}/${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pagado }),
        });
        if (!respuesta.ok) throw new Error(await leerError(respuesta));
        mostrarToast(pagado ? "Ticket liquidado" : "Ticket reabierto");
        await obtenerTickets();
    } catch (error) {
        mostrarToast(error.message);
    }
}

// ---------- DELETE: DELETE /tickets/{id} ----------
async function eliminarTicket(id) {
    if (!confirm("¿Eliminar este ticket de forma permanente?")) return;
    try {
        const respuesta = await fetch(`${API_URL}/${id}`, { method: "DELETE" });
        if (!respuesta.ok) throw new Error(await leerError(respuesta));
        mostrarToast("Ticket eliminado");
        await obtenerTickets();
    } catch (error) {
        mostrarToast(error.message);
    }
}

// ---------- Renderizado ----------
function calcularCobro(t) {
    // Se cobra por hora iniciada (mínimo 1 hora)
    const horas = Math.max(1, Math.ceil((Date.now() - new Date(t.fecha_ingreso)) / 3600000));
    return { horas, total: horas * t.tarifa_hora };
}

const moneda = (n) => n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const escapeHTML = (s) => String(s).replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));

function renderizar() {
    document.getElementById("stat-activos").textContent = tickets.filter((t) => !t.pagado).length;
    document.getElementById("stat-pagados").textContent = tickets.filter((t) => t.pagado).length;

    const texto = buscar.value.trim().toUpperCase();
    const visibles = tickets
        .filter((t) => filtro === "todos" || (filtro === "activos" ? !t.pagado : t.pagado))
        .filter((t) => t.placa.toUpperCase().includes(texto))
        .sort((a, b) => new Date(b.fecha_ingreso) - new Date(a.fecha_ingreso));

    if (visibles.length === 0) {
        lista.innerHTML = `<div class="vacio"><i class="fa-solid fa-square-parking"></i>
            <p>${texto ? "Ninguna placa coincide con la búsqueda." : "No hay tickets en esta vista. Registra un ingreso para empezar."}</p></div>`;
        return;
    }

    lista.innerHTML = visibles.map((t) => {
        const fecha = new Date(t.fecha_ingreso).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
        const { horas, total } = calcularCobro(t);
        const cobro = t.pagado
            ? `<span class="cobro"><i class="fa-solid fa-circle-check"></i> Liquidado</span>`
            : `<span class="cobro">${moneda(total)}</span><br><small>${horas} h · a hoy</small>`;
        const boton = t.pagado
            ? `<button class="btn btn-reabrir" data-accion="reabrir" data-id="${t._id}"><i class="fa-solid fa-rotate-left"></i> Reabrir</button>`
            : `<button class="btn btn-pagar" data-accion="pagar" data-id="${t._id}"><i class="fa-solid fa-cash-register"></i> Liquidar</button>`;
        return `
        <article class="ticket ${t.pagado ? "pagado" : ""}">
            <div class="placa">${escapeHTML(t.placa)}</div>
            <div class="meta">
                <strong>${escapeHTML(t.tipo_vehiculo)} · ${moneda(t.tarifa_hora)}/h</strong>
                <span>Ingreso: ${fecha}</span><br>${cobro}
            </div>
            <div class="acciones">
                ${boton}
                <button class="btn btn-borrar" data-accion="borrar" data-id="${t._id}" aria-label="Eliminar ticket ${escapeHTML(t.placa)}"><i class="fa-solid fa-trash"></i></button>
            </div>
        </article>`;
    }).join("");
}

let toastTimer;
function mostrarToast(mensaje) {
    const toast = document.getElementById("toast");
    toast.textContent = mensaje;
    toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add("hidden"), 3000);
}