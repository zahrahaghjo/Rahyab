from fastapi import APIRouter

from app.modules.chat.router import router as chat_router
from app.modules.events.router import router as events_router
from app.modules.health.router import router as health_router
from app.modules.auth.router import router as auth_router
from app.modules.cases.agents_router import router as agents_router
from app.modules.cases.router import router as cases_router
from app.modules.reservations.router import router as reservations_router
from app.modules.trips.router import router as trips_router
from app.modules.found_items.router import router as found_items_router
from app.modules.summaries.router import router as summaries_router

api_router = APIRouter()
api_router.include_router(chat_router)
api_router.include_router(events_router)
api_router.include_router(health_router, tags=["health"])
api_router.include_router(auth_router, tags=["auth"])
api_router.include_router(cases_router, tags=["cases"])
api_router.include_router(agents_router)
api_router.include_router(reservations_router)
api_router.include_router(trips_router, tags=["trips"])
api_router.include_router(found_items_router)
api_router.include_router(summaries_router)
