import os
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv()

MONGODB_URL = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
DATABASE_NAME = os.getenv("DATABASE_NAME", "vehiculos_park")
ADMIN_KEY = os.getenv("ADMIN_KEY", "admin2026")

cliente_mongo = AsyncIOMotorClient(MONGODB_URL)
base_datos = cliente_mongo[DATABASE_NAME]

# Colecciones asignadas en la matriz (Grupo 12 - AutoPark)
coleccion_vehiculos = base_datos.get_collection("vehiculos_park")
coleccion_novedades = base_datos.get_collection("novedades_patio")


async def verificar_conexion():
    """Verifica la conexión con el servidor de MongoDB al iniciar la app."""
    try:
        await cliente_mongo.admin.command("ping")
        print(f"Conexión exitosa a MongoDB con Motor ({DATABASE_NAME}).")
    except Exception as e:
        print(f"Error al conectar con MongoDB: {e}")
