from datetime import datetime
from typing import Annotated, Optional

from bson import ObjectId
from pydantic import BaseModel, ConfigDict, Field, field_validator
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
            json_schema=core_schema.str_schema(),
            python_schema=core_schema.no_info_plain_validator_function(validate),
            serialization=core_schema.to_string_ser_schema(),
        )


PyObjectId = Annotated[str, _ObjectIdPydanticAnnotation]


def _validar_url_https(v: Optional[str]) -> Optional[str]:
    """Solo se aceptan enlaces públicos válidos https://, nunca Base64 ni binarios."""
    if v is None:
        return v
    v = v.strip()
    if not v.lower().startswith("https://") or " " in v:
        raise ValueError(
            "imagen_url debe ser un enlace público válido que empiece por https://"
        )
    return v


# ------------------------------------------------------------------
# Colección 1: vehiculos_park (Catálogo Maestro)
# ------------------------------------------------------------------
class VehiculoBase(BaseModel):
    placa: str = Field(
        ...,
        min_length=5,
        max_length=8,
        examples=["ABC-123"],
        description="Placa del vehículo",
    )
    tipo_vehiculo: str = Field(
        ...,
        min_length=2,
        max_length=50,
        examples=["Carro"],
        description="Carro, Moto, Camioneta, etc.",
    )
    tarifa_hora: float = Field(
        ...,
        gt=0,
        examples=[5000.0],
        description="Tarifa por hora de estacionamiento (COP)",
    )
    pagado: bool = Field(
        default=False,
        description="False = En parqueadero (activo), True = Liquidado (inactivo)",
    )
    imagen_url: str = Field(
        ...,
        min_length=10,
        max_length=500,
        examples=["https://placehold.co/600x400/png?text=Carro"],
        description="Enlace público https:// de la foto del vehículo",
    )

    _v_img = field_validator("imagen_url")(_validar_url_https)


class VehiculoCreate(VehiculoBase):
    pass


class VehiculoUpdate(BaseModel):
    placa: Optional[str] = Field(None, min_length=5, max_length=8)
    tipo_vehiculo: Optional[str] = Field(None, min_length=2, max_length=50)
    tarifa_hora: Optional[float] = Field(None, gt=0)
    pagado: Optional[bool] = None
    imagen_url: Optional[str] = Field(None, min_length=10, max_length=500)

    _v_img = field_validator("imagen_url")(_validar_url_https)


class Vehiculo(VehiculoBase):
    id: PyObjectId = Field(alias="_id", description="ObjectId de MongoDB")
    fecha_ingreso: datetime = Field(default_factory=datetime.now)

    model_config = ConfigDict(populate_by_name=True, arbitrary_types_allowed=True)


# ------------------------------------------------------------------
# Colección 2: novedades_patio (Operaciones / Movimientos)
# ------------------------------------------------------------------
class NovedadCreate(BaseModel):
    ticket_id: str = Field(
        ...,
        description="_id del ticket en vehiculos_park",
        examples=["654321789abcdef012345678"],
    )
    observacion: str = Field(
        ...,
        min_length=2,
        max_length=300,
        examples=["Vehículo con rayón en la puerta izquierda"],
    )
    hora_reporte: Optional[datetime] = Field(
        default=None, description="Si se omite, el servidor usa la hora actual"
    )

    @field_validator("ticket_id")
    @classmethod
    def _ticket_id_valido(cls, v: str) -> str:
        if not ObjectId.is_valid(v):
            raise ValueError("ticket_id no es un ObjectId válido de MongoDB")
        return v


class Novedad(BaseModel):
    id: PyObjectId = Field(alias="_id")
    ticket_id: str
    placa: Optional[str] = Field(
        default=None, description="Placa del ticket (referencia rápida)"
    )
    observacion: str
    hora_reporte: datetime

    model_config = ConfigDict(populate_by_name=True, arbitrary_types_allowed=True)


class Estadisticas(BaseModel):
    total_catalogo: int
    activos_disponibles: int
    inactivos_agotados: int
    total_operaciones: int
