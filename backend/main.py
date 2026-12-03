from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from typing import List
from bson import ObjectId
from datetime import datetime

from models import TicketParqueo, TicketParqueoCreate, TicketParqueoUpdate
from database import coleccion_vehiculos, verificar_conexion

app = FastAPI(
    title="API Parqueadero Central AutoPark",
    description="API RESTful asíncrona con FastAPI, Motor y MongoDB ",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup_db_client():
    await verificar_conexion()


@app.get("/", tags=["Raíz"])
async def root():
    return {
        "mensaje": "Bienvenido a la API del Parqueadero Central AutoPark",
        "documentacion": "/docs",
    }


@app.post(
    "/tickets",
    response_model=TicketParqueo,
    status_code=status.HTTP_201_CREATED,
    tags=["Tickets de Parqueo"],
    summary="Registrar el ingreso de un nuevo vehículo",
)
async def create_ticket(ticket_in: TicketParqueoCreate):
    # Opcional: verificar si ya hay un vehículo con la misma placa registrado y no pagado
    ticket_existente = await coleccion_vehiculos.find_one(
        {"placa": ticket_in.placa, "pagado": False}
    )

    if ticket_existente:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El vehículo con placa '{ticket_in.placa}' ya se encuentra registrado activamente en el parqueadero.",
        )

    nuevo_ticket = ticket_in.model_dump()
    nuevo_ticket["fecha_ingreso"] = datetime.now()

    resultado = await coleccion_vehiculos.insert_one(nuevo_ticket)
    ticket_creado = await coleccion_vehiculos.find_one({"_id": resultado.inserted_id})

    return ticket_creado


@app.get(
    "/tickets",
    response_model=List[TicketParqueo],
    status_code=status.HTTP_200_OK,
    tags=["Tickets de Parqueo"],
    summary="Listar todos los tickets del parqueadero",
)
async def get_tickets():
    tickets = []
    cursor = coleccion_vehiculos.find()

    async for documento in cursor:
        tickets.append(documento)

    return tickets


@app.get(
    "/tickets/{id}",
    response_model=TicketParqueo,
    status_code=status.HTTP_200_OK,
    tags=["Tickets de Parqueo"],
    summary="Buscar ticket por ObjectId",
)
async def get_ticket_por_id(id: str):
    if not ObjectId.is_valid(id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El formato del ID '{id}' no es un ObjectId válido de MongoDB.",
        )

    ticket = await coleccion_vehiculos.find_one({"_id": ObjectId(id)})

    if ticket:
        return ticket

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"El ticket con ID '{id}' no fue encontrado en la base de datos.",
    )


@app.put(
    "/tickets/{id}",
    response_model=TicketParqueo,
    status_code=status.HTTP_200_OK,
    tags=["Tickets de Parqueo"],
    summary="Actualizar estado (Liquidar/Reabrir) o datos del ticket",
)
async def update_ticket(id: str, ticket_update: TicketParqueoUpdate):
    if not ObjectId.is_valid(id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El formato del ID '{id}' no es un ObjectId válido.",
        )

    datos_a_actualizar = ticket_update.model_dump(exclude_unset=True)

    if len(datos_a_actualizar) > 0:
        resultado_actualizacion = await coleccion_vehiculos.update_one(
            {"_id": ObjectId(id)}, {"$set": datos_a_actualizar}
        )

        if (
            resultado_actualizacion.modified_count == 1
            or resultado_actualizacion.matched_count == 1
        ):
            ticket_modificado = await coleccion_vehiculos.find_one(
                {"_id": ObjectId(id)}
            )
            return ticket_modificado

    ticket_existente = await coleccion_vehiculos.find_one({"_id": ObjectId(id)})

    if ticket_existente:
        return ticket_existente

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"No es posible actualizar. El ticket con ID '{id}' no existe.",
    )


@app.delete(
    "/tickets/{id}",
    status_code=status.HTTP_200_OK,
    tags=["Tickets de Parqueo"],
    summary="Eliminar ticket de MongoDB",
)
async def delete_ticket(id: str):
    if not ObjectId.is_valid(id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El formato del ID '{id}' no es un ObjectId válido.",
        )

    resultado_eliminacion = await coleccion_vehiculos.delete_one({"_id": ObjectId(id)})

    if resultado_eliminacion.deleted_count == 1:
        return {"mensaje": f"Ticket con ID '{id}' eliminado exitosamente de MongoDB."}

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"No es posible eliminar. El ticket con ID '{id}' no existe en la base de datos.",
    )
