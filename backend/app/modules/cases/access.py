from uuid import UUID

from sqlalchemy import ColumnElement, or_

from app.models.case import Case


def agent_can_view_case(agent_id: UUID, case: Case) -> bool:
    """Agents can access unassigned queue cases and their own assigned cases."""
    return case.assigned_agent_id is None or case.assigned_agent_id == agent_id


def can_view_case(*, user_id: UUID, role: str, case: Case) -> bool:
    if role == "admin":
        return True
    if role == "agent":
        return agent_can_view_case(user_id, case)
    return False


def agent_case_visibility_filter(agent_id: UUID) -> ColumnElement[bool]:
    return or_(
        Case.assigned_agent_id.is_(None),
        Case.assigned_agent_id == agent_id,
    )
