import asyncio

from sqlalchemy import select

from app.database.session import SessionLocal, engine
from app.models.user import User
from app.modules.auth.security import hash_password

TEST_USERNAME = "test-passenger"
TEST_PASSWORD = "test-passenger-password"


async def seed() -> None:
    async with SessionLocal() as session:
        user = await session.scalar(
            select(User).where(User.username == TEST_USERNAME)
        )
        if user is None:
            user = User(
                username=TEST_USERNAME,
                password_hash=hash_password(TEST_PASSWORD),
                role="passenger",
            )
            session.add(user)
            action = "created"
        else:
            user.password_hash = hash_password(TEST_PASSWORD)
            user.role = "passenger"
            action = "updated"
        await session.commit()
    print(f"Seeded test account '{TEST_USERNAME}' ({action})")


async def main() -> None:
    try:
        await seed()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
