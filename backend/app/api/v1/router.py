from fastapi import APIRouter
from app.modules.health.router import router as health_router
from app.modules.chat.router import router as chat_router
api_router = APIRouter()
api_router.include_router(health_router, tags=["health"])
api_router.include_router(chat_router)
