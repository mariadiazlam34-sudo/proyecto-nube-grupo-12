from contextlib import asynccontextmanager
from datetime import datetime
from typing import List, Optional

from bson import ObjectId
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

from database import (
    ADMIN_KEY,
    coleccion_novedades,
    coleccion_vehiculos,
    verificar_conexion,
)
from models import (
    Estadisticas,
    Novedad,
    NovedadCreate,
    Vehiculo,
    VehiculoCreate,
    VehiculoUpdate,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await verificar_conexion()
    yield


app = FastAPI(
    title="API Parqueadero Central AutoPark",
    description="API REST con FastAPI + MongoDB Atlas. Colecciones: vehiculos_park y novedades_patio.",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _oid(id: str) -> ObjectId:
    """Convierte a ObjectId o responde 400 si el formato no es válido."""
    if not ObjectId.is_valid(id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El formato del ID '{id}' no es un ObjectId válido de MongoDB.",
        )
    return ObjectId(id)


async def verificar_admin(x_admin_key: Optional[str] = Header(default=None)):
    """Valida la clave de administrador enviada en el header X-Admin-Key."""
    if not x_admin_key or x_admin_key != ADMIN_KEY:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Acceso denegado: clave de administrador inválida o ausente.",
        )


@app.get("/", tags=["Raíz"])
async def root():
    return {
        "mensaje": "Bienvenido a la API del Parqueadero Central AutoPark",
        "documentacion": "/docs",
    }


# ==================================================================
# Colección 1: /vehiculos_park (Catálogo Maestro)
# ==================================================================
@app.get(
    "/vehiculos_park",
    response_model=List[Vehiculo],
    tags=["Vehículos (Colección 1)"],
    summary="Listar todos los tickets",
)
async def listar_vehiculos():
    return [doc async for doc in coleccion_vehiculos.find()]


@app.post(
    "/vehiculos_park",
    response_model=Vehiculo,
    status_code=status.HTTP_201_CREATED,
    tags=["Vehículos (Colección 1)"],
    summary="Registrar el ingreso de un vehículo",
    dependencies=[Depends(verificar_admin)],
)
async def crear_vehiculo(datos: VehiculoCreate):
    duplicado = await coleccion_vehiculos.find_one(
        {"placa": datos.placa, "pagado": False}
    )
    if duplicado:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"El vehículo con placa '{datos.placa}' ya se encuentra activo en el parqueadero.",
        )
    nuevo = datos.model_dump()
    nuevo["fecha_ingreso"] = datetime.now()
    res = await coleccion_vehiculos.insert_one(nuevo)
    return await coleccion_vehiculos.find_one({"_id": res.inserted_id})


@app.get(
    "/vehiculos_park/{id}",
    response_model=Vehiculo,
    tags=["Vehículos (Colección 1)"],
    summary="Buscar ticket por ObjectId",
)
async def obtener_vehiculo(id: str):
    doc = await coleccion_vehiculos.find_one({"_id": _oid(id)})
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"El ticket con ID '{id}' no fue encontrado.",
        )
    return doc


@app.put(
    "/vehiculos_park/{id}",
    response_model=Vehiculo,
    tags=["Vehículos (Colección 1)"],
    summary="Actualizar datos o estado (En parqueadero / Liquidado)",
    dependencies=[Depends(verificar_admin)],
)
async def actualizar_vehiculo(id: str, cambios: VehiculoUpdate):
    oid = _oid(id)
    if not await coleccion_vehiculos.find_one({"_id": oid}, {"_id": 1}):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No es posible actualizar. El ticket con ID '{id}' no existe.",
        )
    datos = cambios.model_dump(exclude_unset=True)
    if datos:
        await coleccion_vehiculos.update_one({"_id": oid}, {"$set": datos})
    return await coleccion_vehiculos.find_one({"_id": oid})


@app.delete(
    "/vehiculos_park/{id}",
    tags=["Vehículos (Colección 1)"],
    summary="Eliminar ticket (y sus novedades)",
    dependencies=[Depends(verificar_admin)],
)
async def eliminar_vehiculo(id: str):
    oid = _oid(id)
    res = await coleccion_vehiculos.delete_one({"_id": oid})
    if res.deleted_count == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No es posible eliminar. El ticket con ID '{id}' no existe.",
        )
    await coleccion_novedades.delete_many({"ticket_id": id})
    return {"mensaje": f"Ticket con ID '{id}' eliminado exitosamente."}


# ==================================================================
# Colección 2: /novedades_patio (Operaciones / Movimientos)
# ==================================================================
@app.get(
    "/novedades_patio",
    response_model=List[Novedad],
    tags=["Novedades (Colección 2)"],
    summary="Listar novedades del patio",
)
async def listar_novedades():
    return [doc async for doc in coleccion_novedades.find().sort("hora_reporte", -1)]


@app.post(
    "/novedades_patio",
    response_model=Novedad,
    status_code=status.HTTP_201_CREATED,
    tags=["Novedades (Colección 2)"],
    summary="Registrar una novedad vinculada a un ticket",
    dependencies=[Depends(verificar_admin)],
)
async def crear_novedad(datos: NovedadCreate):
    ticket_oid = _oid(datos.ticket_id)
    ticket = await coleccion_vehiculos.find_one({"_id": ticket_oid})
    if not ticket:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"El ticket con ID '{datos.ticket_id}' no existe en vehiculos_park.",
        )
    nueva = {
        "ticket_id": datos.ticket_id,
        "placa": ticket.get("placa"),
        "observacion": datos.observacion,
        "hora_reporte": datos.hora_reporte or datetime.now(),
    }
    res = await coleccion_novedades.insert_one(nueva)
    return await coleccion_novedades.find_one({"_id": res.inserted_id})


@app.get(
    "/estadisticas",
    response_model=Estadisticas,
    tags=["Analítica"],
    summary="Indicadores clave del parqueadero",
)
async def estadisticas():
    total = await coleccion_vehiculos.count_documents({})
    activos = await coleccion_vehiculos.count_documents({"pagado": False})
    operaciones = await coleccion_novedades.count_documents({})
    return {
        "total_catalogo": total,
        "activos_disponibles": activos,
        "inactivos_agotados": total - activos,
        "total_operaciones": operaciones,
    }
