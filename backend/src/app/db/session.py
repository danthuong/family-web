from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings

_settings = get_settings()
engine = create_async_engine(
    _settings.database_url,
    pool_pre_ping=True,
    # Test: mỗi test một event loop riêng → không giữ kết nối giữa các loop.
    **(
        {"poolclass": NullPool}
        if _settings.env == "test"
        # Không dùng kết nối "overflow": chúng bị đóng ngay sau khi dùng, mà mở lại thì tốn
        # hơn cả truy vấn (xác thực + dò kiểu enum) → lúc đông khách database chỉ lo mở kết nối.
        else {"pool_size": _settings.db_pool_size, "max_overflow": 0}
    ),
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
