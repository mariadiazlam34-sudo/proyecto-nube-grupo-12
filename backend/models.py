from pydantic import BaseModel, Field, ConfigDict
from typing import Optional, Annotated
from datetime import datetime
from bson import ObjectId
from pydantic_core import core_schema


class _ObjectIdPydanticAnnotation:
    @classmethod
    def __get_pydantic_core_schema__(cls, source_type, handler):
        def validate(v):
            if isinstance(v, ObjectId):
                return str(v)
            if isinstance(v, str) and ObjectId.is_valid(v):
                return v
            raise ValueError("ID inválido de MongoDB (ObjectId)")

        return core_schema.json_or_python_schema(
            json_schema=core_schema.str_schema(), # Instrucción 1: si viene de JSON, que sea texto
            python_schema=core_schema.no_info_plain_validator_function(validate),# Instrucción 2: si viene de Python, usa validate
            serialization=core_schema.to_string_ser_schema(),# Instrucción 3: al salir, conviértelo a texto

        )


PyObjectId = Annotated[str, _ObjectIdPydanticAnnotation]


class TicketParqueoBase(BaseModel):
    placa: str = Field(
        ...,
        min_length=5,
        max_length=8,
        description="Placa del vehículo registrada en el parqueadero",
        example="ABC-123",
    )

    tipo_vehiculo: str = Field(
        ...,
        min_length=3,
        max_length=50,
        description="Tipo de vehículo (Carro, Moto, Bicicleta, etc.)",
        example="Carro",
    )

    tarifa_hora: float = Field(
        ...,
        gt=0,
        description="Tarifa cobrada por hora de estacionamiento",
        example=5000.0,
    )

    pagado: bool = Field(
        default=False,
        description="Estado del ticket: False = En Parqueadero/Patio, True = Liquidado/Pagado",
    )


class TicketParqueoCreate(TicketParqueoBase):
    pass


class TicketParqueoUpdate(BaseModel):
    placa: Optional[str] = Field(None, min_length=5, max_length=8)
    tipo_vehiculo: Optional[str] = Field(None, min_length=3, max_length=50)
    tarifa_hora: Optional[float] = Field(None, gt=0)
    pagado: Optional[bool] = None


class TicketParqueo(TicketParqueoBase):
    id: PyObjectId = Field(
        alias="_id", description="Identificador único ObjectId de MongoDB"
    )

    fecha_ingreso: datetime = Field(
        default_factory=datetime.now, description="Fecha y hora de ingreso del vehículo"
    )

    model_config = ConfigDict(
        populate_by_name=True,
        arbitrary_types_allowed=True,
        json_schema_extra={
            "example": {
                "_id": "654321789abcdef012345678",
                "placa": "ABC-123",
                "tipo_vehiculo": "Carro",
                "tarifa_hora": 5000.0,
                "pagado": False,
                "fecha_ingreso": "2026-11-23T08:30:00",
            }
        },
    )
