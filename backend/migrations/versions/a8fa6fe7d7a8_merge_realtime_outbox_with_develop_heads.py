"""merge realtime outbox with develop heads"""

from typing import Sequence, Union

revision: str = 'a8fa6fe7d7a8'
down_revision: Union[str, Sequence[str], None] = ('c4d9e7f2a1b6', 'd258ece02aae')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
