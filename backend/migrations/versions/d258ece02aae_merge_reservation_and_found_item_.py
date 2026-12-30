"""merge reservation and found item migration heads"""

from typing import Sequence, Union

revision: str = 'd258ece02aae'
down_revision: Union[str, None] = ('c34b11d902aa', 'd8f1a47c92b0')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
