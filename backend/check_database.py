
import asyncio

from sqlalchemy import text
from app.database.session import engine


async def check_database():
    try:
        async with engine.connect() as connection:
            result = await connection.execute(
                text("""
                    SELECT tablename
                    FROM pg_tables
                    WHERE schemaname = 'public'
                    ORDER BY tablename;
                """)
            )

            tables = [row[0] for row in result.fetchall()]

            expected_tables = {
                "users",
                "vehicles",
                "trips",
                "cases",
                "found_reports",
                "messages",
                "reservations",
                "case_history",
            }

            print("Tables found:")
            for table in tables:
                print(f"  - {table}")

            print(f"\nTotal tables: {len(tables)}")

            missing = expected_tables - set(tables)

            if not missing:
                print("SUCCESS: All 8 project tables exist.")
            else:
                print("MISSING TABLES:", sorted(missing))

    except Exception as error:
        print("Database check failed:", error)

    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(check_database())
