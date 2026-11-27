import os
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()

MONGODB_URL = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
DATABASE_NAME = os.getenv("DATABASE_NAME", "Cluster0")

cliente_mongo = AsyncIOMotorClient(MONGODB_URL)
base_datos = cliente_mongo[DATABASE_NAME]

# Colección de vehículos en la base de datos
coleccion_vehiculos = base_datos.get_collection("vehiculos_park")


async def verificar_conexion():
    """Verifica la conexión con el servidor de MongoDB al iniciar la app"""
    try:
        await cliente_mongo.admin.command("ping")
        print("Conexión exitosa a MongoDB con Motor (AutoPark).")
    except Exception as e:
        print(f"Error al conectar con MongoDB: {e}")
