"""model_for(workspace, purpose): the model a job uses, the workspace's choice or the .env default."""
from .catalog import allowed, default_for


def choice_for(workspace, purpose: str) -> str | None:
    """The workspace's choice for a purpose if it is still allowed (listed, key set), else None."""
    choices = getattr(workspace, "ai_models", None) if workspace is not None else None
    model = choices.get(purpose) if isinstance(choices, dict) else None
    return model if allowed(purpose, model) else None


def model_for(workspace, purpose: str) -> str:
    """Unset or invalid choices (unknown model, key removed from .env) fall back to the .env default."""
    return choice_for(workspace, purpose) or default_for(purpose)
